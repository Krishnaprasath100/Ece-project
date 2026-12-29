from __future__ import annotations

import json
import os
import secrets
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path
from typing import Any, Literal

from . import accounts, chat, planner

from fastapi import Depends, Request, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[2]
_DEFAULT_DB = "/tmp/ece_lab.sqlite3" if os.environ.get("VERCEL") else "database/ece_lab.sqlite3"
DATABASE_SETTING = Path(os.environ.get("ECE_LAB_DB_PATH", _DEFAULT_DB))
DB_PATH = DATABASE_SETTING if DATABASE_SETTING.is_absolute() else ROOT / DATABASE_SETTING
_INITIALIZED_DB_KEY: str | None = None

def get_database_url() -> str:
    url = (
        os.environ.get("DATABASE_URL")
        or os.environ.get("POSTGRES_URL")
        or os.environ.get("NEON_DATABASE_URL")
        or ""
    ).strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    return url

class _PgRow(dict):
    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)

class _PgCursor:
    def __init__(self, cursor: Any) -> None:
        self._cursor = cursor

    @property
    def rowcount(self) -> int:
        return self._cursor.rowcount

    def fetchone(self) -> _PgRow | None:
        row = self._cursor.fetchone()
        return _PgRow(row) if row is not None else None

    def fetchall(self) -> list[_PgRow]:
        return [_PgRow(row) for row in self._cursor.fetchall()]

class _PgConnection:
    def __init__(self, conn: Any) -> None:
        self._conn = conn

    @staticmethod
    def _adapt(sql: str) -> str:
        adapted = sql.replace("?", "%s")
        if "to_char(" not in adapted:
            adapted = adapted.replace(
                "CURRENT_TIMESTAMP",
                "to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')",
            )
        return adapted

    def execute(self, sql: str, params: Any = ()) -> _PgCursor:
        cur = self._conn.cursor()
        cur.execute(self._adapt(sql), params)
        return _PgCursor(cur)

    def executemany(self, sql: str, seq_of_params: Any) -> _PgCursor:
        cur = self._conn.cursor()
        cur.executemany(self._adapt(sql), seq_of_params)
        return _PgCursor(cur)

PROJECT_SEED = [{'title': 'IoT air quality monitor',
                     'category': 'Internet of Things',
                     'level': 'Beginner',
                     'summary': 'Build a connected air-quality monitor with a documented sensor and a '
                                'microcontroller profile.',
                     'board': 'ESP32 DevKit',
                     'tags': ['air quality', 'IoT', 'sensors'],
                     'status': 'Curated outline'},
 {'title': 'Smart irrigation controller',
      'category': 'Automation and Control',
      'level': 'Intermediate',
      'summary': 'Explore soil-moisture based irrigation control, system blocks, and '
                 'firmware structure.',
      'board': 'Arduino Uno',
      'tags': ['irrigation', 'control', 'sensor'],
      'status': 'Curated outline'},
 {'title': 'ESP32 RC car',
      'category': 'Robotics',
      'level': 'Intermediate',
      'summary': 'Plan a two-motor rover around an ESP32 and a motor-driver interface. '
                 'Validate the chosen hardware before wiring.',
      'board': 'ESP32 DevKit',
      'tags': ['robotics', 'motors', 'ESP32'],
      'status': 'Curated outline'},
 {'title': 'Water-level monitor',
      'category': 'Embedded Systems',
      'level': 'Beginner',
      'summary': 'Model a water-level monitoring workflow with sensor input and alert '
                 'outputs.',
      'board': 'ESP32 DevKit',
      'tags': ['water', 'ultrasonic', 'embedded'],
      'status': 'Curated outline'},
 {'title': 'STM32 sensor data logger',
      'category': 'Embedded Systems',
      'level': 'Advanced',
      'summary': 'Study a board-specific data-logging architecture using an STM32 '
                 'development board profile.',
      'board': 'STM32 Nucleo',
      'tags': ['STM32', 'logging', 'embedded'],
      'status': 'Curated outline'},
 {'title': 'Flame detection alarm',
      'category': 'Sensors and Instrumentation',
      'level': 'Beginner',
      'summary': 'Trace a sensor-to-alarm system with explicit hardware selection and '
                 'safety review.',
      'board': 'Arduino Uno',
      'tags': ['safety', 'sensor', 'alarm'],
      'status': 'Curated outline'}]

COMPONENTS = [{'id': 'board-esp32-devkit',
                   'name': 'ESP32 DevKit',
                   'category': 'Microcontroller boards',
                   'maker': 'Espressif ecosystem',
                   'model': 'DevKit profile',
                   'voltage': 'Board variant dependent',
                   'protocols': ['Wi-Fi', 'Bluetooth', 'UART', 'SPI', 'I²C'],
                   'simulator': 'Not integrated',
                   'price_inr': None,
                   'price_note': 'Not verified',
                   'datasheet': None,
                   'note': 'Board profile is generic; confirm the exact module and board revision before '
                           'wiring.'},
 {'id': 'board-arduino-uno',
      'name': 'Arduino Uno',
      'category': 'Microcontroller boards',
      'maker': 'Arduino',
      'model': 'Uno family profile',
      'voltage': 'Board revision dependent',
      'protocols': ['UART', 'SPI', 'I²C'],
      'simulator': 'Not integrated',
      'price_inr': None,
      'price_note': 'Not verified',
      'datasheet': None,
      'note': 'Select an exact board revision for pin and electrical limits.'},
 {'id': 'sensor-hc-sr04',
      'name': 'HC-SR04 ultrasonic module',
      'category': 'Sensors',
      'maker': 'Multiple vendors',
      'model': 'HC-SR04',
      'voltage': 'Verify module revision',
      'protocols': ['Digital trigger/echo'],
      'simulator': 'Not integrated',
      'price_inr': None,
      'price_note': 'Not verified',
      'datasheet': None,
      'note': 'Echo voltage compatibility must be checked for the selected controller.'},
 {'id': 'actuator-dc-motor',
      'name': 'Brushed DC motor',
      'category': 'Actuators',
      'maker': 'Multiple vendors',
      'model': 'Unspecified',
      'voltage': 'Select motor first',
      'protocols': [],
      'simulator': 'Not integrated',
      'price_inr': None,
      'price_note': 'Not verified',
      'datasheet': None,
      'note': 'Motor current and supply requirements are model specific; do not connect '
              'directly to GPIO.'},
 {'id': 'passive-resistor',
      'name': 'Resistor',
      'category': 'Passive components',
      'maker': 'Multiple vendors',
      'model': 'Unspecified',
      'voltage': 'Part dependent',
      'protocols': [],
      'simulator': 'Not integrated',
      'price_inr': None,
      'price_note': 'Not verified',
      'datasheet': None,
      'note': 'Choose resistance, tolerance, power rating, and package for the circuit.'}]

BOARDS = [{'id': 'esp32-devkit',
               'name': 'ESP32 DevKit',
               'family': 'ESP32',
               'vendor': 'Espressif ecosystem',
               'details': 'Generic board profile. Exact module, pinout, voltage limits, and revision '
                          'are not specified.',
               'compatibility': 'Profile only; no simulator integration'},
 {'id': 'arduino-uno',
      'name': 'Arduino Uno',
      'family': 'AVR',
      'vendor': 'Arduino',
      'details': 'Family profile. Select a board revision before relying on pin mappings or '
                 'limits.',
      'compatibility': 'Profile only; no simulator integration'},
 {'id': 'stm32-nucleo',
      'name': 'STM32 Nucleo',
      'family': 'STM32',
      'vendor': 'STMicroelectronics',
      'details': 'Nucleo board family profile. Exact Nucleo SKU is required for verified '
                 'pin data.',
      'compatibility': 'Profile only; no simulator integration'}]

BOARDS.extend([
    {'id': 'arduino-nano-family',
         'name': 'Arduino Nano family',
         'family': 'AVR / compatible variants',
         'vendor': 'Multiple revisions',
         'details': 'Family listing only. MCU, voltage, pinout, and bootloader vary by exact '
                    'revision.',
         'compatibility': 'Exact revision required'},
    {'id': 'arduino-mega-family',
         'name': 'Arduino Mega family',
         'family': 'AVR / compatible variants',
         'vendor': 'Multiple revisions',
         'details': 'Family listing only. Confirm exact board revision and pin map.',
         'compatibility': 'Exact revision required'},
    {'id': 'esp32-wroom-family',
         'name': 'ESP32-WROOM module family',
         'family': 'ESP32',
         'vendor': 'Espressif module family',
         'details': 'Module family profile; development-board wiring and exposed pins depend '
                    'on carrier board.',
         'compatibility': 'Exact module and carrier required'},
    {'id': 'esp32-s3-family',
         'name': 'ESP32-S3 family',
         'family': 'ESP32-S3',
         'vendor': 'Espressif ecosystem',
         'details': 'Family listing only. Exact module and development board are required for '
                    'pin and electrical data.',
         'compatibility': 'Exact revision required'},
    {'id': 'esp8266-family',
         'name': 'ESP8266 development boards',
         'family': 'ESP8266',
         'vendor': 'Multiple vendors',
         'details': 'Board layouts and exposed pins vary across development boards.',
         'compatibility': 'Exact board required'},
    {'id': 'stm32-bluepill-family',
         'name': 'STM32 Blue Pill family',
         'family': 'STM32F1 compatible boards',
         'vendor': 'Multiple vendors',
         'details': 'Clone and MCU variants exist. Verify the exact device marking and board '
                    'revision.',
         'compatibility': 'Exact device required'},
    {'id': 'stm32-nucleo-family',
         'name': 'STM32 Nucleo families',
         'family': 'STM32',
         'vendor': 'STMicroelectronics',
         'details': 'Nucleo is a range of boards. Select the full NUCLEO SKU for pinout and '
                    'specifications.',
         'compatibility': 'Exact SKU required'},
    {'id': 'rp2040-pico-family',
         'name': 'Raspberry Pi Pico family',
         'family': 'RP2040 / variant dependent',
         'vendor': 'Raspberry Pi and compatible vendors',
         'details': 'Pico-family board revision and MCU variant must be selected before using '
                    'pin data.',
         'compatibility': 'Exact board required'},
    {'id': 'lpc2148-family',
         'name': 'LPC2148 development board',
         'family': 'ARM7TDMI-S',
         'vendor': 'Multiple vendors',
         'details': 'Development-board layout varies. Verify exact schematic and device '
                    'documentation.',
         'compatibility': 'Exact board required'},
])

def generic_component(component_id: str, name: str, category: str, safety_note: str) -> dict[str, Any]:
    return {"id":component_id,"name":name,"category":category,"maker":"Multiple vendors / exact manufacturer not selected",
        "model":"Family name only","voltage":"Not verified","protocols":[],"simulator":"Not integrated",
        "price_inr":None,"price_note":"Not verified","datasheet":None,"note":safety_note}

COMPONENTS.extend([
    generic_component(
        "board-arduino-nano",
        "Arduino Nano",
        "Microcontroller boards",
        "Exact revision required; do not reuse pin maps across Nano variants.",
    ),
    generic_component(
        "board-arduino-mega",
        "Arduino Mega",
        "Microcontroller boards",
        "Exact revision required; confirm MCU and logic voltage.",
    ),
    generic_component(
        "board-esp32-wroom",
        "ESP32-WROOM",
        "Microcontroller boards",
        "Module name alone does not specify the development board or exposed pins.",
    ),
    generic_component(
        "board-esp32-s3",
        "ESP32-S3",
        "Microcontroller boards",
        "Select exact module and carrier board before using pin data.",
    ),
    generic_component(
        "board-esp8266",
        "ESP8266 development board",
        "Microcontroller boards",
        "Board-level pin labels and voltage limits vary by carrier.",
    ),
    generic_component(
        "board-stm32-bluepill",
        "STM32 Blue Pill",
        "Microcontroller boards",
        "Clone boards and MCU variants exist; verify exact device marking.",
    ),
    generic_component(
        "board-stm32-nucleo",
        "STM32 Nucleo",
        "Microcontroller boards",
        "Exact Nucleo SKU required for supported pin and electrical data.",
    ),
    generic_component(
        "board-pico",
        "Raspberry Pi Pico",
        "Microcontroller boards",
        "Confirm exact board and MCU revision before configuring pins.",
    ),
    generic_component(
        "board-lpc2148",
        "LPC2148 development board",
        "Microcontroller boards",
        "Use the exact board schematic and device documentation.",
    ),
    generic_component(
        "sensor-pir",
        "PIR motion sensor module",
        "Sensors",
        "Module output, supply, and timing behavior are vendor-specific.",
    ),
    generic_component(
        "sensor-dht11",
        "DHT11 sensor module",
        "Sensors",
        "Check the exact sensor and breakout datasheets; timing and accuracy vary.",
    ),
    generic_component(
        "sensor-dht22",
        "DHT22 / AM2302 family",
        "Sensors",
        "Confirm exact sensor variant and recommended interface timing.",
    ),
    generic_component(
        "sensor-mq135",
        "MQ-135 gas sensor module",
        "Sensors",
        "Heater power, calibration, conditioning, and gas selectivity require review.",
    ),
    generic_component(
        "sensor-mq2",
        "MQ-2 gas sensor module",
        "Sensors",
        "Heater power and module output voltage require exact part review.",
    ),
    generic_component(
        "sensor-flame",
        "Flame sensor module",
        "Sensors",
        "Module behavior is not a certified fire detection system.",
    ),
    generic_component(
        "sensor-ldr",
        "Photoresistor / LDR",
        "Sensors",
        "Resistance varies with light; choose a suitable divider and verify ratings.",
    ),
    generic_component(
        "sensor-soil-moisture",
        "Soil moisture sensor",
        "Sensors",
        "Probe material, excitation, corrosion, and output type vary by model.",
    ),
    generic_component(
        "sensor-water-level",
        "Water-level sensor",
        "Sensors",
        "Check isolation, corrosion, fluid compatibility, and supply requirements.",
    ),
    generic_component(
        "sensor-temperature",
        "Temperature sensor family",
        "Sensors",
        "Exact sensor and interface are required to determine limits and accuracy.",
    ),
    generic_component(
        "sensor-pressure",
        "Pressure sensor family",
        "Sensors",
        "Pressure range, media compatibility, and output interface are unspecified.",
    ),
    generic_component(
        "sensor-accelerometer",
        "Accelerometer module",
        "Sensors",
        "Select exact IC or module to confirm range and bus behavior.",
    ),
    generic_component(
        "sensor-gyroscope",
        "Gyroscope module",
        "Sensors",
        "Select exact IC or module to confirm range and bus behavior.",
    ),
    generic_component(
        "sensor-imu",
        "IMU module",
        "Sensors",
        "Exact sensor combination, address, and voltage limits are unknown.",
    ),
    generic_component(
        "sensor-gps",
        "GNSS/GPS receiver module",
        "Sensors",
        "Antenna, supply, interface, and regional performance vary by module.",
    ),
    generic_component(
        "sensor-current",
        "Current sensor module",
        "Sensors",
        "Range, isolation, burden, and conductor ratings require exact model data.",
    ),
    generic_component(
        "sensor-voltage",
        "Voltage measurement module",
        "Sensors",
        "Divider ratio, isolation, and maximum input are not specified.",
    ),
    generic_component(
        "actuator-servo",
        "Servo motor",
        "Actuators",
        "Stall current and supply requirements depend on the exact servo.",
    ),
    generic_component(
        "actuator-stepper",
        "Stepper motor",
        "Actuators",
        "Requires a compatible driver; phase current and voltage are model-specific.",
    ),
    generic_component(
        "actuator-relay",
        "Relay module",
        "Actuators",
        "Contact ratings and coil drive requirements are model-specific.",
    ),
    generic_component(
        "actuator-solenoid",
        "Solenoid",
        "Actuators",
        "Inductive load; select a driver and suppression for the exact load.",
    ),
    generic_component(
        "actuator-buzzer",
        "Buzzer",
        "Actuators",
        "Active/passive type and current draw are unspecified.",
    ),
    generic_component(
        "actuator-led",
        "LED indicator",
        "Actuators",
        "Use a current-limiting design and verify LED forward characteristics.",
    ),
    generic_component(
        "actuator-lcd",
        "LCD module",
        "Displays",
        "Controller, supply, backlight current, and interface vary by display.",
    ),
    generic_component(
        "actuator-oled",
        "OLED module",
        "Displays",
        "Controller, resolution, interface, and supply vary by module.",
    ),
    generic_component(
        "comm-hc05",
        "HC-05 Bluetooth module",
        "Communication modules",
        "Breakout-board logic-level behavior depends on the specific module.",
    ),
    generic_component(
        "comm-hc06",
        "HC-06 Bluetooth module",
        "Communication modules",
        "Breakout-board logic-level behavior depends on the specific module.",
    ),
    generic_component(
        "comm-lora",
        "LoRa radio module",
        "Communication modules",
        "Frequency band, antenna, duty cycle, and regional rules depend on exact module.",
    ),
    generic_component(
        "comm-gsm",
        "GSM module",
        "Communication modules",
        "Peak current and network compatibility require exact module and carrier information.",
    ),
    generic_component(
        "comm-lte",
        "4G LTE module",
        "Communication modules",
        "Supply peaks, antenna, modem SKU, and carrier bands must be checked.",
    ),
    generic_component(
        "comm-rfid",
        "RFID reader module",
        "Communication modules",
        "Frequency, antenna, tag support, and interface depend on exact reader.",
    ),
    generic_component(
        "comm-can",
        "CAN transceiver/module",
        "Communication modules",
        "A transceiver and suitable bus termination are required; exact parts vary.",
    ),
    generic_component(
        "power-liion",
        "Li-ion battery",
        "Power components",
        "Cell chemistry, protection, charge limits, and thermal design are unspecified.",
    ),
    generic_component(
        "power-lipo",
        "LiPo battery",
        "Power components",
        "Cell rating, protection, charge profile, and handling require exact pack data.",
    ),
    generic_component(
        "power-bms",
        "Battery management system",
        "Power components",
        "Cell count, chemistry, current, and protection thresholds are model-specific.",
    ),
    generic_component(
        "power-buck",
        "Buck converter module",
        "Power components",
        "Input range, output range, current, and thermal limits are unverified.",
    ),
    generic_component(
        "power-boost",
        "Boost converter module",
        "Power components",
        "Input range, output range, current, and thermal limits are unverified.",
    ),
    generic_component(
        "power-regulator",
        "Voltage regulator",
        "Power components",
        "Exact part and thermal design are needed to determine safe operating range.",
    ),
    generic_component(
        "power-charger",
        "Battery charging module",
        "Power components",
        "Cell chemistry and charge profile must match the exact battery.",
    ),
    generic_component(
        "power-solar",
        "Solar panel",
        "Power components",
        "Voltage/current vary with panel and conditions; use a compatible charger.",
    ),
    generic_component(
        "power-wireless",
        "Wireless charging module",
        "Power components",
        "Transmitter/receiver pairing and power limits depend on exact hardware.",
    ),
    generic_component(
        "passive-capacitor",
        "Capacitor",
        "Passive components",
        "Capacitance, voltage rating, polarity, ESR, and dielectric are unspecified.",
    ),
    generic_component(
        "passive-diode",
        "Diode",
        "Passive components",
        "Reverse voltage, forward current, and thermal ratings depend on exact part.",
    ),
    generic_component(
        "passive-transistor",
        "Transistor",
        "Passive components",
        "Device polarity, gain, current, voltage, and drive requirements are unspecified.",
    ),
    generic_component(
        "passive-mosfet",
        "MOSFET",
        "Passive components",
        "Gate drive, RDS(on), SOA, voltage, and thermal data are part-specific.",
    ),
    generic_component(
        "passive-ic",
        "Integrated circuit",
        "Passive components",
        "Select an exact IC and package before designing around it.",
    ),
    generic_component(
        "passive-connector",
        "Electrical connector",
        "Passive components",
        "Current, voltage, pitch, gender, and mating part are unspecified.",
    ),
    generic_component(
        "passive-breadboard",
        "Solderless breadboard",
        "Prototyping",
        "Contact ratings and layout vary; unsuitable for mains or high-current work.",
    ),
    generic_component(
        "passive-jumper",
        "Jumper wire",
        "Prototyping",
        "Wire gauge, insulation, and current capacity are not specified.",
    ),
    generic_component(
        "passive-pcb",
        "PCB base material",
        "PCB components",
        "Stackup, copper weight, finish, and fabrication tolerances are unspecified.",
    ),
])

for component in COMPONENTS:
    component.update({
        "manufacturer":component.get("maker"), "model_number":None, "product_image":None,
        "model_3d":None, "datasheet_url":component.get("datasheet"), "pin_configuration":None,
        "operating_voltage":component.get("voltage","Not verified"), "maximum_voltage":None,
        "current_requirements":None, "electrical_specifications":{},
        "communication_protocols":component.get("protocols",[]), "compatible_boards":[],
        "compatible_modules":[], "estimated_price_inr":None,
        "supplier_inventory":"not checked", "last_verification_date":None,
        "simulator_support":"not integrated", "alternative_components":[],
        "catalogue_status":"name-only family record",
    })

class ProjectIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    category: str = Field(default="Embedded Systems", max_length=80)
    level: str = Field(default="Beginner", max_length=40)
    summary: str = Field(default="", max_length=1000)
    board: str = Field(default="Unselected", max_length=80)

class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=120)
    category: str | None = Field(default=None, max_length=80)
    level: str | None = Field(default=None, max_length=40)
    summary: str | None = Field(default=None, max_length=1000)
    board: str | None = Field(default=None, max_length=80)

class PinProfile(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=80)
    direction: Literal["input", "output", "bidirectional", "passive", "unknown"] = "unknown"
    signal_type: Literal["digital", "analog", "power", "ground", "communication", "unknown"] = "unknown"
    note: str = Field(default="", max_length=180)

class CircuitNode(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    component_id: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=100)
    x: float = Field(ge=0, le=10000)
    y: float = Field(ge=0, le=10000)
    pins: list[PinProfile] = Field(default_factory=list, max_length=32)
    metadata_source: Literal["catalogue", "user_entered"] = "catalogue"

class CircuitEdge(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    source: str = Field(min_length=1, max_length=80)
    source_pin: str = Field(min_length=1, max_length=80)
    target: str = Field(min_length=1, max_length=80)
    target_pin: str = Field(min_length=1, max_length=80)
    label: str = Field(default="", max_length=80)

class CircuitWorkspaceIn(BaseModel):
    nodes: list[CircuitNode] = Field(default_factory=list, max_length=160)
    edges: list[CircuitEdge] = Field(default_factory=list, max_length=500)
    zoom: float = Field(default=1, ge=0.35, le=2.5)

class ProjectCreate(ProjectIn):
    circuit: CircuitWorkspaceIn | None = None

class FirmwareFileIn(BaseModel):
    filename: str = Field(default="main.ino", min_length=1, max_length=120, pattern=r"^[A-Za-z0-9_.-]+$")
    language: Literal["arduino", "c", "python"] = "arduino"
    content: str = Field(default="", max_length=100000)

class VisualWorkspaceIn(BaseModel):
    objects: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    settings: dict[str, Any] = Field(default_factory=dict)

class DemoSessionIn(BaseModel):
    demo_id: Literal["rc-car", "water-level", "fire-alarm"]
    output_summary: str = Field(default="", max_length=500)

def _init_db(db: Any, is_postgres: bool = False) -> None:
    pk = "SERIAL PRIMARY KEY" if is_postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
    now_default = (
        "(to_char(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))"
        if is_postgres
        else "CURRENT_TIMESTAMP"
    )
    db.execute("CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    db.execute(f"""CREATE TABLE IF NOT EXISTS projects (
            id {pk}, title TEXT NOT NULL, category TEXT NOT NULL,
            level TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', board TEXT NOT NULL DEFAULT 'Unselected',
            created_at TEXT NOT NULL DEFAULT {now_default}, saved INTEGER NOT NULL DEFAULT 0 CHECK(saved IN (0,1))
        )""")
    db.execute("""CREATE TABLE IF NOT EXISTS guided_plans (
            project_id INTEGER PRIMARY KEY, plan_json TEXT NOT NULL
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS circuit_workspaces (
            project_id INTEGER PRIMARY KEY, workspace_json TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT {now_default}
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS circuit_history (
            id {pk},
            project_id INTEGER NOT NULL,
            project_title TEXT NOT NULL,
            board TEXT NOT NULL DEFAULT 'Unselected',
            workspace_json TEXT NOT NULL,
            firmware_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL DEFAULT {now_default}
        )""")
    db.execute("CREATE INDEX IF NOT EXISTS idx_circuit_history_project ON circuit_history(project_id, id DESC)")
    db.execute(f"""CREATE TABLE IF NOT EXISTS firmware_files (
            project_id INTEGER NOT NULL, filename TEXT NOT NULL, language TEXT NOT NULL,
            content TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT {now_default},
            PRIMARY KEY(project_id, filename)
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS visual_workspaces (
            project_id INTEGER NOT NULL, kind TEXT NOT NULL, workspace_json TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT {now_default}, PRIMARY KEY(project_id, kind)
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS simulation_sessions (
            id {pk}, project_id INTEGER, demo_id TEXT NOT NULL,
            output_summary TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT {now_default}
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS member_api_keys (
            member_id INTEGER PRIMARY KEY,
            provider TEXT NOT NULL,
            model TEXT NOT NULL,
            encrypted_key TEXT NOT NULL,
            key_hint TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT {now_default}
        )""")
    db.execute("CREATE TABLE IF NOT EXISTS component_categories (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE)")
    db.execute(f"""CREATE TABLE IF NOT EXISTS components (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, category_id TEXT NOT NULL,
            metadata_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT {now_default},
            FOREIGN KEY(category_id) REFERENCES component_categories(id)
        )""")
    db.execute("CREATE INDEX IF NOT EXISTS idx_components_category ON components(category_id)")
    db.execute(f"""CREATE TABLE IF NOT EXISTS microcontrollers (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, family TEXT NOT NULL,
            profile_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT {now_default}
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS component_pins (
            id {pk}, component_id TEXT NOT NULL,
            pin_name TEXT NOT NULL, direction TEXT, metadata_json TEXT NOT NULL DEFAULT '{{}}',
            FOREIGN KEY(component_id) REFERENCES components(id)
        )""")
    db.execute(f"""CREATE TABLE IF NOT EXISTS microcontroller_pins (
            id {pk}, microcontroller_id TEXT NOT NULL,
            pin_name TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{{}}',
            FOREIGN KEY(microcontroller_id) REFERENCES microcontrollers(id)
        )""")
    accounts.schema(db, pk, is_postgres)
    # Retain seed marker in app_meta so deleting all projects never re-seeds on restart.
    seeded = db.execute("SELECT 1 FROM app_meta WHERE key=?", ("projects_seeded",)).fetchone()
    if not seeded:
        existing_count = db.execute("SELECT COUNT(*) FROM projects").fetchone()[0]
        if existing_count == 0:
            db.executemany(
                "INSERT INTO projects(title,category,level,summary,board) VALUES(?,?,?,?,?)",
                [(p["title"], p["category"], p["level"], p["summary"], p["board"]) for p in PROJECT_SEED],
            )
        db.execute(
            "INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT DO NOTHING",
            ("projects_seeded", "1"),
        )
    for item in COMPONENTS:
        category_id = item["category"].lower().replace(" ", "-")
        db.execute(
            "INSERT INTO component_categories(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
            (category_id, item["category"]),
        )
        db.execute(
            "INSERT INTO components(id,name,category_id,metadata_json) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
            (item["id"], item["name"], category_id, json.dumps(item)),
        )
    for board in BOARDS:
        db.execute(
            "INSERT INTO microcontrollers(id,name,family,profile_json) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
            (board["id"], board["name"], board["family"], json.dumps(board)),
        )

@contextmanager
def connect():
    global _INITIALIZED_DB_KEY
    pg_url = get_database_url()
    if pg_url:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(pg_url, row_factory=dict_row)
        try:
            with conn:
                wrapper = _PgConnection(conn)
                if _INITIALIZED_DB_KEY != pg_url:
                    _init_db(wrapper, is_postgres=True)
                    _INITIALIZED_DB_KEY = pg_url
                yield wrapper
        finally:
            conn.close()
        return

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db_key = f"sqlite:{DB_PATH}"
    try:
        with db:
            if _INITIALIZED_DB_KEY != db_key:
                _init_db(db, is_postgres=False)
                _INITIALIZED_DB_KEY = db_key
            yield db
    finally:
        db.close()

def setup_key() -> str:
    configured = os.environ.get("ECE_ADMIN_KEY", "")
    if configured or get_database_url() or os.environ.get("VERCEL"):
        return configured
    path = DB_PATH.with_name("admin-setup.txt")
    try:
        with path.open("x", encoding="ascii") as file:
            file.write(secrets.token_urlsafe(24))
    except FileExistsError:
        pass
    return path.read_text(encoding="ascii").strip()


def initialize() -> None:
    global _INITIALIZED_DB_KEY
    _INITIALIZED_DB_KEY = None
    with connect() as db:
        if not db.execute("SELECT 1 FROM members WHERE admin=1").fetchone():
            setup_key()

@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize()
    yield

def authorize(request: Request):
    path = request.scope["route"].path
    if request.method != "GET" and request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        raise HTTPException(403, "Open ECE LAB directly to continue.")
    if not path.startswith("/api/") or path == "/api/health":
        return
    member = current_member(request)
    if not member:
        raise HTTPException(401, "Log in to continue.")
    if path.startswith("/api/admin/") and not member["admin"]:
        raise HTTPException(403, "Administrator access required.")
    request.state.uid = member["id"]
    if "project_id" in request.path_params:
        with connect() as db:
            if not db.execute("SELECT id FROM projects WHERE id=? AND owner_id=?",
                              (request.path_params["project_id"], member["id"])).fetchone():
                raise HTTPException(404, "Project not found")


app = FastAPI(
          dependencies=[Depends(authorize)],
          title="ECE LAB API",
          version="0.2.0",
          description="Local project, catalogue, circuit workspace, firmware source, virtual demo, and preview persistence API.",
          lifespan=lifespan,
      )
app.include_router(chat.router)
chat.configure(connect)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:8000", "http://localhost:8000"],
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)

def project_row(row: sqlite3.Row) -> dict[str, Any]:
    result = dict(row)
    result["saved"] = bool(result["saved"])
    return result

@app.get("/api/health")
def health() -> dict[str, Any]:
    db_label = "PostgreSQL (Neon)" if get_database_url() else "SQLite local development"
    return {
        "status": "ok",
        "service": "ECE LAB API",
        "database": db_label,
        "frontend_exists": FRONTEND.exists(),
    }

@app.get("/api/dashboard")
def dashboard(request: Request) -> dict[str, Any]:
    with connect() as db:
        total = db.execute("SELECT COUNT(*) FROM projects WHERE owner_id=?", (request.state.uid,)).fetchone()[0]
        saved = db.execute("SELECT COUNT(*) FROM projects WHERE saved=1 AND owner_id=?", (request.state.uid,)).fetchone()[0]
        simulations = db.execute("SELECT COUNT(*) FROM simulation_sessions WHERE owner_id=?", (request.state.uid,)).fetchone()[0]
        component_count = db.execute("SELECT COUNT(*) FROM components").fetchone()[0]
        recent = db.execute("SELECT * FROM projects WHERE owner_id=? ORDER BY created_at DESC, id DESC LIMIT 4", (request.state.uid,)).fetchall()
        popular = [db.execute("SELECT * FROM projects WHERE title=? AND owner_id=? ORDER BY id LIMIT 1", (seed["title"], request.state.uid)).fetchone() for seed in PROJECT_SEED[:3]]
    return {
        "stats": {
            "projects": total,
            "saved": saved,
            "components": component_count,
            "simulations": simulations,
        },
        "recent_projects": [project_row(x) for x in recent],
        "popular_projects": [project_row(x) for x in popular if x is not None],
        "boards": BOARDS,
    }

@app.get("/api/projects")
def list_projects(
    request: Request,
    q: str = Query(default="", max_length=120),
    category: str = Query(default="", max_length=80),
    level: str = Query(default="", max_length=40),
    saved: bool | None = None,
) -> list[dict[str, Any]]:
    sql = "SELECT * FROM projects WHERE owner_id=? AND (LOWER(title) LIKE LOWER(?) OR LOWER(summary) LIKE LOWER(?) OR LOWER(category) LIKE LOWER(?)) AND (?='' OR category=?) AND (?='' OR level=?)"
    values: list[Any] = [request.state.uid, f"%{q}%", f"%{q}%", f"%{q}%", category, category, level, level]
    if saved is not None:
        sql += " AND saved=?"
        values.append(int(saved))
    sql += " ORDER BY created_at DESC, id DESC"
    with connect() as db:
        return [project_row(row) for row in db.execute(sql, values).fetchall()]

@app.post("/api/projects", status_code=201)
def create_project(request: Request, payload: ProjectCreate) -> dict[str, Any]:
    with connect() as db:
        new_id = db.execute(
            "INSERT INTO projects(title,category,level,summary,board,owner_id) VALUES(?,?,?,?,?,?) RETURNING id",
            (payload.title.strip(), payload.category, payload.level, payload.summary.strip(), payload.board, request.state.uid),
        ).fetchone()[0]
        if payload.circuit is not None:
            workspace_json = payload.circuit.model_dump_json()
            db.execute("INSERT INTO circuit_workspaces(project_id,workspace_json) VALUES(?,?)",
                       (new_id, workspace_json))
            record_circuit_history(db, new_id, workspace_json)
        row = db.execute("SELECT * FROM projects WHERE id=?", (new_id,)).fetchone()
    return project_row(row)

@app.get("/api/projects/{project_id}")
def get_project(project_id: int) -> dict[str, Any]:
    with connect() as db:
        row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project_row(row)

@app.patch("/api/projects/{project_id}")
def update_project(project_id: int, payload: ProjectUpdate) -> dict[str, Any]:
    changes = payload.model_dump(exclude_unset=True) if hasattr(payload, "model_dump") else payload.dict(exclude_unset=True)
    if not changes:
        return get_project(project_id)
    with connect() as db:
        row = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")
        columns = ", ".join(f"{key}=?" for key in changes)
        db.execute(f"UPDATE projects SET {columns} WHERE id=?", (*changes.values(), project_id))
        updated = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        db.execute(
            "UPDATE circuit_history SET project_title=?, board=? WHERE project_id=?",
            (updated["title"], updated["board"], project_id),
        )
    return project_row(updated)

@app.post("/api/projects/{project_id}/duplicate", status_code=201)
def duplicate_project(request: Request, project_id: int) -> dict[str, Any]:
    with connect() as db:
        row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")
        new_id = db.execute(
            "INSERT INTO projects(title,category,level,summary,board,owner_id) VALUES(?,?,?,?,?,?) RETURNING id",
            (f"{row['title']} copy", row['category'], row['level'], row['summary'], row['board'], request.state.uid),
        ).fetchone()[0]
        db.execute("INSERT INTO guided_plans SELECT ?,plan_json FROM guided_plans WHERE project_id=?", (new_id,project_id))
        for workspace in db.execute("SELECT kind,workspace_json FROM visual_workspaces WHERE project_id=?", (project_id,)).fetchall():
            db.execute(
                "INSERT INTO visual_workspaces(project_id,kind,workspace_json) VALUES(?,?,?)",
                (new_id,workspace["kind"],workspace["workspace_json"]),
            )
        circuit = db.execute("SELECT workspace_json FROM circuit_workspaces WHERE project_id=?", (project_id,)).fetchone()
        if circuit:
            db.execute(
                "INSERT INTO circuit_workspaces(project_id,workspace_json) VALUES(?,?)",
                (new_id,circuit["workspace_json"]),
            )
        for file in db.execute("SELECT filename,language,content FROM firmware_files WHERE project_id=?", (project_id,)).fetchall():
            db.execute(
                "INSERT INTO firmware_files(project_id,filename,language,content) VALUES(?,?,?,?)",
                (new_id,file["filename"],file["language"],file["content"]),
            )
        duplicate = db.execute("SELECT * FROM projects WHERE id=?", (new_id,)).fetchone()
    return project_row(duplicate)

@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int) -> dict[str, bool]:
    with connect() as db:
        db.execute("DELETE FROM guided_plans WHERE project_id=?", (project_id,))
        db.execute("DELETE FROM firmware_files WHERE project_id=?", (project_id,))
        db.execute("DELETE FROM circuit_workspaces WHERE project_id=?", (project_id,))
        db.execute("DELETE FROM circuit_history WHERE project_id=?", (project_id,))
        db.execute("DELETE FROM visual_workspaces WHERE project_id=?", (project_id,))
        cursor = db.execute("DELETE FROM projects WHERE id=?", (project_id,))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Project not found")
    return {"deleted": True}

@app.patch("/api/projects/{project_id}/saved")
def toggle_saved(project_id: int) -> dict[str, Any]:
    with connect() as db:
        row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Project not found")
        db.execute("UPDATE projects SET saved=? WHERE id=?", (0 if row["saved"] else 1, project_id))
        updated = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    return project_row(updated)

def require_project(project_id: int) -> dict[str, Any]:
    with connect() as db:
        row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project_row(row)

def record_circuit_history(db: Any, project_id: int, workspace_json: str) -> None:
    project = db.execute("SELECT title, board FROM projects WHERE id=?", (project_id,)).fetchone()
    if project is None:
        return
    firmware_rows = db.execute(
        "SELECT filename, language, content, updated_at FROM firmware_files WHERE project_id=? ORDER BY filename",
        (project_id,),
    ).fetchall()
    firmware_json = json.dumps([dict(r) for r in firmware_rows])
    existing = db.execute(
        "SELECT id FROM circuit_history WHERE project_id=? ORDER BY id DESC LIMIT 1",
        (project_id,),
    ).fetchone()
    if existing:
        db.execute(
            """UPDATE circuit_history
               SET project_title=?, board=?, workspace_json=?, firmware_json=?, created_at=CURRENT_TIMESTAMP
               WHERE id=?""",
            (project["title"], project["board"], workspace_json, firmware_json, existing["id"]),
        )
    else:
        db.execute(
            """INSERT INTO circuit_history(project_id, project_title, board, workspace_json, firmware_json)
               VALUES(?, ?, ?, ?, ?)""",
            (project_id, project["title"], project["board"], workspace_json, firmware_json),
        )

@app.get("/api/circuit-history")
def list_circuit_history(request: Request, project_id: int | None = None, limit: int = Query(default=40, ge=1, le=100)) -> list[dict[str, Any]]:
    with connect() as db:
        if project_id is not None:
            rows = db.execute(
                """SELECT h.*, p.title AS current_title, p.board AS current_board
                   FROM circuit_history h
                   JOIN projects p ON p.id = h.project_id AND p.owner_id=?
                   WHERE h.project_id=?
                   ORDER BY h.created_at DESC, h.id DESC LIMIT ?""",
                (request.state.uid, project_id, limit),
            ).fetchall()
        else:
            rows = db.execute(
                """SELECT h.*, p.title AS current_title, p.board AS current_board
                   FROM circuit_history h
                   JOIN projects p ON p.id = h.project_id AND p.owner_id=?
                   ORDER BY h.created_at DESC, h.id DESC LIMIT ?""",
                (request.state.uid, limit),
            ).fetchall()
        seen_projects: set[int] = set()
        entries: list[dict[str, Any]] = []
        for row in rows:
            pid = row["project_id"]
            seen_projects.add(pid)
            workspace = json.loads(row["workspace_json"])
            firmware = json.loads(row["firmware_json"] or "[]")
            if not firmware:
                fw_rows = db.execute(
                    "SELECT filename, language, content, updated_at FROM firmware_files WHERE project_id=? ORDER BY filename",
                    (pid,),
                ).fetchall()
                firmware = [dict(r) for r in fw_rows]
            entries.append({
                "id": row["id"],
                "project_id": pid,
                "project_title": row["current_title"] or row["project_title"],
                "board": row["current_board"] or row["board"],
                "workspace": workspace,
                "node_count": len(workspace.get("nodes", [])),
                "edge_count": len(workspace.get("edges", [])),
                "firmware": firmware,
                "created_at": row["created_at"],
            })
        # Include previously saved circuit_workspaces that predate circuit_history snapshots.
        ws_sql = (
            """SELECT cw.project_id, cw.workspace_json, cw.updated_at, p.title, p.board
               FROM circuit_workspaces cw
               JOIN projects p ON p.id = cw.project_id AND p.owner_id=?"""
            + (" WHERE cw.project_id=?" if project_id is not None else "")
            + " ORDER BY cw.updated_at DESC, cw.project_id DESC"
        )
        params = (request.state.uid, project_id) if project_id is not None else (request.state.uid,)
        ws_rows = db.execute(ws_sql, params).fetchall()
        for row in ws_rows:
            pid = row["project_id"]
            if pid in seen_projects:
                continue
            workspace = json.loads(row["workspace_json"])
            if not workspace.get("nodes") and not workspace.get("edges"):
                continue
            fw_rows = db.execute(
                "SELECT filename, language, content, updated_at FROM firmware_files WHERE project_id=? ORDER BY filename",
                (pid,),
            ).fetchall()
            entries.append({
                "id": None,
                "project_id": pid,
                "project_title": row["title"],
                "board": row["board"],
                "workspace": workspace,
                "node_count": len(workspace.get("nodes", [])),
                "edge_count": len(workspace.get("edges", [])),
                "firmware": [dict(r) for r in fw_rows],
                "created_at": row["updated_at"],
            })
    return entries[:limit]

@app.delete("/api/circuit-history/{history_id}")
def delete_circuit_history(request: Request, history_id: int) -> dict[str, bool]:
    with connect() as db:
        cursor = db.execute("DELETE FROM circuit_history WHERE id=? AND project_id IN (SELECT id FROM projects WHERE owner_id=?)", (history_id, request.state.uid))
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="History entry not found")
    return {"deleted": True}

@app.get("/api/projects/{project_id}/circuit")
def get_circuit(project_id: int) -> dict[str, Any]:
    require_project(project_id)
    with connect() as db:
        row = db.execute("SELECT workspace_json, updated_at FROM circuit_workspaces WHERE project_id=?", (project_id,)).fetchone()
    if row is None:
        return {"project_id": project_id, "nodes": [], "edges": [], "zoom": 1, "updated_at": None}
    return {"project_id": project_id, **json.loads(row["workspace_json"]), "updated_at": row["updated_at"]}

@app.put("/api/projects/{project_id}/circuit")
def save_circuit(project_id: int, payload: CircuitWorkspaceIn) -> dict[str, Any]:
    project = require_project(project_id)
    workspace = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
    workspace_json = json.dumps(workspace)
    with connect() as db:
        db.execute("""INSERT INTO circuit_workspaces(project_id,workspace_json,updated_at)
            VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(project_id) DO UPDATE SET
            workspace_json=excluded.workspace_json, updated_at=CURRENT_TIMESTAMP""", (project_id, workspace_json))
        record_circuit_history(db, project_id, workspace_json)
    return {
        "project_id": project_id,
        "project_title": project["title"],
        **workspace,
        "saved": True,
        "history_saved": True,
    }

@app.post("/api/projects/{project_id}/circuit/validate")
def validate_circuit(project_id: int, payload: CircuitWorkspaceIn) -> dict[str, Any]:
    require_project(project_id)
    nodes = {node.id: node for node in payload.nodes}
    findings: list[dict[str, str]] = []
    if len(nodes) != len(payload.nodes):
        findings.append(
            {"severity":"error", "code":"duplicate_node_id", "message":"The workspace contains duplicate component IDs."},
        )
    for node in payload.nodes:
        pin_ids = [pin.id for pin in node.pins]
        if len(pin_ids) != len(set(pin_ids)):
            findings.append(
                {"severity":"error", "code":"duplicate_pin_id", "message":f"{node.label} has duplicate terminal IDs."},
            )
        if not node.pins:
            findings.append(
                {"severity":"warning", "code":"pin_data_missing", "message":f"{node.label} has no terminal labels. Add exact part pin data before wiring."},
            )
    seen: set[tuple[str, str, str, str]] = set()
    for edge in payload.edges:
        if edge.source not in nodes or edge.target not in nodes:
            findings.append(
                {"severity":"error", "code":"missing_node", "message":f"Connection {edge.id} refers to a component that is no longer on the canvas."},
            )
            continue
        src = next((pin for pin in nodes[edge.source].pins if pin.id == edge.source_pin), None)
        dst = next((pin for pin in nodes[edge.target].pins if pin.id == edge.target_pin), None)
        if src is None or dst is None:
            findings.append(
                {"severity":"error", "code":"missing_pin", "message":f"Connection {edge.id} refers to a terminal that does not exist."},
            )
            continue
        key = tuple(sorted([(edge.source, edge.source_pin), (edge.target, edge.target_pin)]))
        normalized = (key[0][0], key[0][1], key[1][0], key[1][1])
        if normalized in seen:
            findings.append(
                {"severity":"warning", "code":"duplicate_connection", "message":f"Connection {edge.id} duplicates an existing wire."},
            )
        seen.add(normalized)
        if edge.source == edge.target:
            findings.append(
                {"severity":"warning", "code":"same_component", "message":f"Connection {edge.id} connects two terminals on the same component."},
            )
        if src.direction == "input" and dst.direction == "input":
            findings.append(
                {"severity":"warning", "code":"direction_review", "message":f"Both ends of {edge.id} are marked as inputs in user-entered metadata."},
            )
        if src.direction == "output" and dst.direction == "output":
            findings.append(
                {"severity":"warning", "code":"direction_review", "message":f"Both ends of {edge.id} are marked as outputs in user-entered metadata."},
            )
    for pin in [pin for node in payload.nodes for pin in node.pins]:
        if pin.direction == "unknown" or pin.signal_type == "unknown":
            findings.append({"severity":"info", "code":"metadata_incomplete", "message":f"Terminal “{pin.name}” has incomplete user-entered metadata."})
    return {"project_id":project_id, "status":"manual_electrical_review_required", "electrical_approval":False,
        "summary":"Structural checks only. Voltage, current, power, and board-specific pin compatibility are not verified by this workspace.",
        "findings":findings}

@app.get("/api/projects/{project_id}/firmware")
def get_firmware(project_id: int) -> list[dict[str, Any]]:
    require_project(project_id)
    with connect() as db:
        rows = db.execute(
                   "SELECT filename,language,content,updated_at FROM firmware_files WHERE project_id=? ORDER BY filename",
                   (project_id,),
               ).fetchall()
    return [dict(row) for row in rows]

@app.put("/api/projects/{project_id}/firmware")
def save_firmware(project_id: int, payload: FirmwareFileIn) -> dict[str, Any]:
    require_project(project_id)
    with connect() as db:
        db.execute("""INSERT INTO firmware_files(project_id,filename,language,content,updated_at)
            VALUES(?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(project_id,filename) DO UPDATE SET
            language=excluded.language, content=excluded.content, updated_at=CURRENT_TIMESTAMP""",
            (project_id,payload.filename,payload.language,payload.content))
        row = db.execute(
                  "SELECT filename,language,content,updated_at FROM firmware_files WHERE project_id=? AND filename=?",
                  (project_id,payload.filename),
              ).fetchone()
        fw_rows = db.execute(
            "SELECT filename, language, content, updated_at FROM firmware_files WHERE project_id=? ORDER BY filename",
            (project_id,),
        ).fetchall()
        db.execute(
            "UPDATE circuit_history SET firmware_json=? WHERE project_id=?",
            (json.dumps([dict(r) for r in fw_rows]), project_id),
        )
    return dict(row)

@app.post("/api/projects/{project_id}/firmware/generate")
def generate_firmware(project_id: int) -> dict[str, Any]:
    project = require_project(project_id)
    plan = project_plan(project_id)
    if plan:
        return {"filename":"main.ino", "language":"arduino", "content":plan["code"],
                "compile_status":"not_run", "hardware_tested":False}
    code = f'''// ECE LAB starter template — not compiled or hardware-tested.
// Project: {project['title'].replace(chr(10), ' ').replace(chr(13), ' ')}
// Target profile: {project['board'].replace(chr(10), ' ').replace(chr(13), ' ')}
// No GPIO assignments are generated because an exact board revision and
// verified circuit pin mapping have not been selected.

void setup() {{
  Serial.begin(115200);
  Serial.println("ECE LAB project starting");
}}

void loop() {{
  // Add sensor reads and output control after the circuit is validated.
  delay(1000);
}}
'''
    return {"filename":"main.ino", "language":"arduino", "content":code, "compile_status":"not_run", "hardware_tested":False}

@app.post("/api/planner")
def preview_plan(payload: planner.Request):
    return planner.plan(payload)


@app.post("/api/planner/build", status_code=201)
def create_guided_project(request: Request, payload: planner.Request):
    plan = planner.plan(payload)
    if "choices" in plan:
        raise HTTPException(422, detail=plan["answer"])
    circuit = CircuitWorkspaceIn(**plan["circuit"])
    assembly = VisualWorkspaceIn(**plan["assembly"])
    available = {part["id"] for part in list_components(q="", category="")}
    if any(node.component_id not in available for node in circuit.nodes):
        raise HTTPException(409, detail="A required part is missing from the catalogue.")
    title = plan["title"] if payload.previous else payload.idea.strip().splitlines()[0][:120]
    with connect() as db:
        project_id = db.execute(
            "INSERT INTO projects(title,category,level,summary,board,saved,owner_id) VALUES(?,?,?,?,?,1,?) RETURNING id",
            (title, "Guided prototype", "Beginner", plan["goal"], plan["board"], request.state.uid),
        ).fetchone()[0]
        db.execute("INSERT INTO guided_plans VALUES(?,?)", (project_id, json.dumps(plan)))
        circuit_json = json.dumps(circuit.model_dump())
        db.execute("INSERT INTO circuit_workspaces(project_id,workspace_json) VALUES(?,?)",
                   (project_id, circuit_json))
        db.execute("INSERT INTO visual_workspaces(project_id,kind,workspace_json) VALUES(?,?,?)",
                   (project_id, "assembly", json.dumps(assembly.model_dump())))
        db.execute("INSERT INTO firmware_files(project_id,filename,language,content) VALUES(?,?,?,?)",
                   (project_id, "main.ino", "arduino", plan["code"]))
        record_circuit_history(db, project_id, circuit_json)
    return {"id": project_id}


@app.get("/api/projects/{project_id}/plan")
def project_plan(project_id: int):
    require_project(project_id)
    with connect() as db:
        row = db.execute("SELECT plan_json FROM guided_plans WHERE project_id=?", (project_id,)).fetchone()
    return json.loads(row[0]) if row else None


@app.post("/api/assistant")
def assistant(request: Request, payload: dict[str, str]) -> dict[str, Any]:
    query = (payload.get("query") or "").strip()[:300]
    if not query:
        raise HTTPException(status_code=422, detail="Enter a question first")
    terms = {part.lower() for part in query.replace("?", " ").replace(",", " ").split() if len(part) > 2}
    with connect() as db:
        projects = [project_row(row) for row in db.execute("SELECT * FROM projects WHERE owner_id=? ORDER BY id", (request.state.uid,)).fetchall()]
    project_hits = [p for p in projects if terms & set(f"{p['title']} {p['category']} {p['summary']} {p['board']}".lower().split())]
    component_hits = list({item["id"]:item for term in terms for item in list_components(q=term, category="")}.values())
    pin_question = any(word in query.lower() for word in ("pin", "connect", "wire", "gpio", "voltage", "current"))
    if pin_question:
        answer = (
            "The catalogue does not identify exact board revisions or verified electrical limits, "
            "so I can't approve a wiring recommendation. Select exact parts and confirm their "
            "datasheets before connecting them."
        )
    elif project_hits:
        answer = (
            "I found matching project outlines in the local catalogue. These records are starting "
            "points and don't include validated build instructions or experimental results."
        )
    elif component_hits:
        answer = "I found matching component catalogue entries. Their exact variant, datasheet, price, and simulator support still need verification."
    else:
        answer = "I couldn't find a matching record in the local engineering catalogue. This assistant searches curated local data; no generative AI service is connected."
    return {"answer":answer,"mode":"local_catalogue_retrieval","model_connected":False,
        "sources":[{"type":"project","id":p["id"],"title":p["title"]} for p in project_hits[:4]]+
                  [{"type":"component","id":c["id"],"title":c["name"]} for c in component_hits[:4]],
        "confidence":"catalogue match" if project_hits or component_hits else "no matching source"}

@app.get("/api/projects/{project_id}/export")
def export_project(project_id: int) -> dict[str, Any]:
    project = require_project(project_id)
    with connect() as db:
        sessions = [dict(row) for row in db.execute(
                                             "SELECT id,demo_id,output_summary,created_at FROM simulation_sessions WHERE project_id=? ORDER BY id DESC",
                                             (project_id,),
                                         ).fetchall()]
    return {"project":project,"plan":project_plan(project_id),"circuit":get_circuit(project_id),"firmware":get_firmware(project_id),
        "assembly":get_visual_workspace(project_id,"assembly"),"pcb_preview":get_visual_workspace(project_id,"pcb"),
        "virtual_demo_sessions":sessions,
        "export_note":"Project data export. No electrical verification, compilation, hardware test, or physical simulation is implied."}

@app.get("/api/projects/{project_id}/workspace/{kind}")
def get_visual_workspace(project_id: int, kind: Literal["assembly", "pcb"]) -> dict[str, Any]:
    require_project(project_id)
    with connect() as db:
        row = db.execute(
                  "SELECT workspace_json,updated_at FROM visual_workspaces WHERE project_id=? AND kind=?",
                  (project_id,kind),
              ).fetchone()
    if row is None:
        return {"project_id":project_id,"kind":kind,"objects":[],"settings":{},"updated_at":None}
    return {"project_id":project_id,"kind":kind,**json.loads(row["workspace_json"]),"updated_at":row["updated_at"]}

@app.put("/api/projects/{project_id}/workspace/{kind}")
def save_visual_workspace(project_id: int, kind: Literal["assembly", "pcb"], payload: VisualWorkspaceIn) -> dict[str, Any]:
    require_project(project_id)
    workspace = payload.model_dump() if hasattr(payload,"model_dump") else payload.dict()
    with connect() as db:
        db.execute("""INSERT INTO visual_workspaces(project_id,kind,workspace_json,updated_at)
        VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(project_id,kind) DO UPDATE SET
        workspace_json=excluded.workspace_json, updated_at=CURRENT_TIMESTAMP""", (project_id,kind,json.dumps(workspace)))
    return {"project_id":project_id,"kind":kind,**workspace,"saved":True}

@app.get("/api/simulations")
def list_simulations(request: Request) -> list[dict[str, Any]]:
    with connect() as db:
        return [dict(row) for row in db.execute("SELECT * FROM simulation_sessions WHERE owner_id=? ORDER BY id DESC LIMIT 20", (request.state.uid,)).fetchall()]

@app.post("/api/simulations", status_code=201)
def record_simulation(request: Request, payload: DemoSessionIn, project_id: int | None = None) -> dict[str, Any]:
    if project_id is not None:
        if require_project(project_id)["owner_id"] != request.state.uid:
            raise HTTPException(404, "Project not found")
    with connect() as db:
        sim_id = db.execute(
            "INSERT INTO simulation_sessions(project_id,demo_id,output_summary,owner_id) VALUES(?,?,?,?) RETURNING id",
            (project_id, payload.demo_id, payload.output_summary.strip(), request.state.uid),
        ).fetchone()[0]
        row = db.execute("SELECT * FROM simulation_sessions WHERE id=?", (sim_id,)).fetchone()
    return dict(row)

@app.get("/api/components")
def list_components(q: str = Query(default="", max_length=120), category: str = Query(default="", max_length=80)) -> list[dict[str, Any]]:
    with connect() as db:
        rows = db.execute("SELECT metadata_json FROM components ORDER BY category_id,name").fetchall()
    return [item for row in rows if (item:=json.loads(row["metadata_json"])) and q.lower() in json.dumps(item).lower() and (not category or item["category"]==category)]

@app.get("/api/boards")
def list_boards() -> list[dict[str, str]]:
    with connect() as db:
        return [json.loads(row["profile_json"]) for row in db.execute("SELECT profile_json FROM microcontrollers ORDER BY name").fetchall()]

@app.get("/api/learning")
def learning() -> list[dict[str, str]]:
    return [
        {'title': 'Circuit fundamentals',
             'track': 'Foundations',
             'description': 'Voltage, current, resistance, polarity, and safe measurement '
                            'practices.'},
        {'title': 'Embedded C workflow',
             'track': 'Embedded systems',
             'description': 'A practical path from a board profile to structured firmware and '
                            'debugging.'},
        {'title': 'Sensors and interfaces',
             'track': 'Instrumentation',
             'description': 'Digital and analog interfaces, signal conditioning, and datasheet '
                            'reading.'},
        {'title': 'Robotics control',
             'track': 'Robotics',
             'description': 'Motor drivers, power domains, control loops, and system integration.'},
    ]

@app.get("/api/modules")
def modules() -> list[dict[str, str]]:
    return [
        {'id': 'circuit-workspace',
             'title': 'Circuit Workspace',
             'state': 'Available · structural only',
             'description': 'Persisted schematic nodes and wires with structural lint. Electrical '
                            'compatibility is not verified.'},
        {'id': 'three-d-studio',
             'title': '3D Model Studio',
             'state': 'Conceptual preview',
             'description': 'Interactive procedural isometric primitives. No verified or '
                            'manufacturing CAD models are included.'},
        {'id': 'pcb-workspace',
             'title': 'PCB Design Workspace',
             'state': 'Placement preview',
             'description': 'Persisted generic block placement with simple geometry checks. No '
                            'real footprints, routing, or Gerber export.'},
        {'id': 'code-studio',
             'title': 'Code Studio',
             'state': 'Available · source only',
             'description': 'Save and edit firmware source. Starter generation avoids unverified '
                            'GPIO assignments; build tools are not connected.'},
        {'id': 'simulation-lab',
             'title': 'Simulation Lab',
             'state': 'Virtual logic demos',
             'description': 'Interactive software demonstrations. These do not simulate circuit '
                            'physics or physical hardware.'},
        {'id': 'ai-assistant',
             'title': 'ECE Assistant',
             'state': 'Local catalogue search',
             'description': 'Deterministic retrieval from local project and component records. No '
                            'generative model is connected.'},
        {'id': 'documentation',
             'title': 'Documentation',
             'state': 'Available',
             'description': 'Getting-started guidance and project catalogue documentation.'},
        {"id":"settings","title":"Settings","state":"Available","description":"Appearance and local workspace preferences."},
        {'id': 'profile',
             'title': 'User Profile',
             'state': 'Local only',
             'description': 'A browser-local display profile. This is not an authenticated user '
                            'account.'},
        {'id': 'notifications',
             'title': 'Activity',
             'state': 'Available',
             'description': 'Recent local virtual demonstration sessions.'},
    ]

@app.get("/api/docs-content")
def docs_content() -> list[dict[str, str]]:
    return [
        {'title': 'Project data',
             'description': 'Starter records are curated outlines. They do not claim complete '
                            'engineering validation, simulation, or experimental results.'},
        {'title': 'Circuit workspace',
             'description': 'Canvas nodes and edges persist by project. Terminal labels can be '
                            'entered manually. Structural warnings do not verify voltage, current, '
                            'pin capability, or safe wiring.'},
        {'title': 'Component metadata',
             'description': 'Unverified prices, stock, datasheet URLs, and pin assignments are '
                            'omitted. Exact part variants must be checked before design decisions.'},
        {'title': 'Firmware and builds',
             'description': 'Firmware source saves locally. Starter code is not compiled or '
                            'hardware-tested. Arduino CLI, ESP-IDF, and other build tools are not '
                            'integrated.'},
        {'title': 'Virtual demonstrations',
             'description': 'Demo controls update a deterministic software state model. They do '
                            'not solve electrical circuits or model real devices.'},
        {'title': '3D and PCB',
             'description': '3D primitives and PCB placement blocks are conceptual previews, not '
                            'exact CAD footprints, manufacturing models, routed boards, or '
                            'production exports.'},
        {'title': 'Local persistence',
             'description': 'Projects and workspaces are stored in SQLite on this computer. This '
                            'is a single-user local app; authentication and cloud sharing are not '
                            'available.'},
        {'title': 'API reference',
             'description': 'Interactive OpenAPI documentation is available at /docs while the '
                            'local server is running.'},
    ]

FRONTEND = next(
    (
        p
        for p in (
            ROOT / "frontend",
            Path(__file__).resolve().parent / "static",
            Path.cwd() / "frontend",
        )
        if p.exists()
    ),
    Path(__file__).resolve().parent / "static",
)
current_member = accounts.install(app, connect, FRONTEND, setup_key)
if FRONTEND.exists():
    app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
