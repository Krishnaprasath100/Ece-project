"""Local student project recipes. Every artifact uses the same pin map."""
import re

from pydantic import BaseModel, Field


class Request(BaseModel):
    idea: str = Field(min_length=1, max_length=1000)
    previous: str = Field(default="", max_length=1000)


# Sensor package, detectable terms, default comparator and test value.
RECIPES = {
    "Water level indicator": ("water-level", r"water|flood|tank|rain", ">=", 650),
    "Soil moisture indicator": ("soil", r"soil|plant|irrigat|moisture", ">=", 600),
    "Automatic night light": ("ldr", r"light sensor|dark|night|ldr|street ?light|photoresistor", "<=", 350),
    "Motion detector": ("pir", r"motion|\bpir\b|intruder|burglar|theft", ">=", 1),
    "Flame indicator": ("flame", r"fire|flame", "<=", 0),
    "Temperature indicator": ("temperature", r"temp(erature)?\b|heat|thermometer", ">=", 550),
    "Air quality indicator": ("mq135", r"air quality|pollution|mq.?135", ">=", 500),
    "Gas sensor indicator": ("mq2", r"gas|smoke|mq.?2\b", ">=", 500),
    "Parking distance indicator": ("hc-sr04", r"distance|parking|ultrasonic|hc.?sr04|obstacle|proximity", "<=", 20),
    "Blinking LED": ("timer", r"blink|flash|led timer", ">=", 500),
}
BOARD = "Arduino Uno R3"
INPUTS = {title: value for title, value in RECIPES.items() if value[0] != "timer"}


def combined_request(titles, mode):
    if mode not in ("any", "all") or not 2 <= len(titles) <= 3:
        return None
    if len(set(titles)) != len(titles) or any(t not in INPUTS for t in titles):
        return None
    return Request(idea=mode.title() + " match: " + " + ".join(titles))


def plan(request):
    mode, _, names = request.idea.partition(" match: ")
    titles = names.split(" + ")
    if combined_request(titles, mode.lower()):
        return combine(titles, mode.lower())
    text = request.idea.strip().lower()
    matches = [k for k, (_, pattern, _, _) in RECIPES.items() if re.search(pattern, text)]
    if 2 <= len(matches) <= 3 and all(t in INPUTS for t in matches):
        return {"choices": [combined_request(matches, mode).idea for mode in ("any", "all")] + matches,
                "answer": "I can combine these inputs on an Uno with one LED. Choose Any match to light it when at least one condition is true, or All match to require every condition. The preview uses default thresholds. Other outputs and networking are outside this build."}
    if not matches and request.previous in RECIPES and re.search(r"threshold|limit|above|below|every|active (low|high)|set to|>=|<=|^\d+$", text):
        matches = [request.previous]
    if len(matches) != 1:
        return {"choices": matches or list(RECIPES), "answer":
                "Choose one of these examples or name two or three sensor inputs together. The blinking timer runs separately." if matches else
                "For a custom system, use Connect AI for a detailed design. For a local prototype, name up to three sensors from these examples and describe when the LED should turn on."}
    title = matches[0]
    sensor, _, op, limit = RECIPES[title]
    digital = sensor in ("pir", "flame")
    timer = sensor == "timer"
    distance = sensor == "hc-sr04"
    maximum = 5000 if timer else 400 if distance else 1 if digital else 1023
    minimum = 50 if timer else 2 if distance else 0
    units = "ms" if timer else "cm" if distance else "logic level" if digital else "raw ADC"
    match = re.search(r"(?:threshold|above|below|every|limit|at|>=|<=|set to)\s*(?:of |to |is |[:=] *)?(\d+)\b", text)
    if match or text.isdecimal():
        limit = int(match[1]) if match else int(text)
        if digital:
            op = ">=" if limit else "<="
        if timer and re.search(r"\d\s*(?:s|sec|seconds?)\b", text):
            limit *= 1000
        if units == "raw ADC" and re.search(r"\d\s*(?:%|°|c\b|degrees?|ppm|percent)", text):
            return {"choices": [title], "answer": "This module needs calibration before it can measure physical units. Try a raw threshold from 0 to 1023."}

        if not minimum <= limit <= maximum:
            return {"choices": [title], "answer": f"Choose a value from {minimum} to {maximum} {units} for {title}."}
    if not timer and not digital:
        if "above" in text or ">=" in text:
            op = ">="
        elif "below" in text or "<=" in text:
            op = "<="
    if digital and ("active low" in text or "active high" in text):
        limit = int("active high" in text)
        op = ">=" if limit else "<="
    goal = (f"Switch the LED every {limit} ms. Vary the interval to compare blink rates." if timer else
            f"Read the sensor and turn on the LED when the reading is {op} {limit} ({units}). Log readings in Serial Monitor at 9600 baud.")
    if not (timer or digital or distance):
        goal += " Calibrate the direction and threshold using samples from your module. Raw counts have no physical units."
    result = build(title, sensor, goal, op, limit, minimum, maximum, units)
    if re.search(r"esp32|esp8266|raspberry|pump|relay|buzzer|servo|motor|sms|wifi|wi-fi|iot|bluetooth|lcd|oled", text):
        result["scope"] = "I can prototype the input with an Uno R3 and an LED. The other requested hardware or connectivity is outside this example."
    return result


def build(title, sensor, goal, op, limit, minimum, maximum, units):
    timer = sensor == "timer"
    distance = sensor == "hc-sr04"
    digital = sensor in ("pir", "flame")
    ldr = sensor == "ldr"
    nodes, edges = [], []

    def add(key, part, name, x, y):
        nodes.append(dict(id=key, component_id=part, label=name, x=x, y=y, pins=[]))

    def wire(a, pin, b, end, signal="digital"):
        for key, name, direction in [(a, pin, "output"), (b, end, "input")]:
            pins = next(n["pins"] for n in nodes if n["id"] == key)
            if not any(p["id"] == name for p in pins):
                pins.append(dict(id=name, name=name, signal_type=signal,
                                 direction="passive" if key in ("res", "divider", "led") or signal in ("power","ground") else direction))
        edges.append(dict(id=f"w{len(edges)}", source=a, source_pin=pin, target=b, target_pin=end, label=signal))

    add("uno", "board-arduino-uno", BOARD, 300 if not timer else 40, 55)
    add("res", "passive-resistor", "1 kΩ resistor", 565 if not timer else 300, 55)
    add("led", "actuator-led", "Red indicator LED", 565 if not timer else 300, 275)
    setup = ""
    if not timer:
        name = {"ldr": "Photoresistor", "temperature": "Analog temperature module",
                "soil": "Soil moisture module", "pir": "PIR module", "flame": "Flame module",
                "hc-sr04": "HC-SR04", "water-level": "Water level module",
                "mq2": "MQ-2 module", "mq135": "MQ-135 module"}[sensor]
        add("input", "sensor-" + ("soil-moisture" if sensor == "soil" else sensor), name, 35, 55)
        wire("uno", "5V", "input", "1" if ldr else "VCC", "power")
        if ldr:
            add("divider", "passive-resistor", "10 kΩ resistor", 35, 275)
            wire("input", "2", "divider", "1", "analog")
            wire("divider", "2", "uno", "GND", "ground")
        else:
            wire("input", "GND", "uno", "GND", "ground")
        if distance:
            wire("uno", "D7", "input", "TRIG")
            wire("input", "ECHO", "uno", "D2")
            setup = "  pinMode(7, OUTPUT);\n  pinMode(2, INPUT);\n"
            read = """  digitalWrite(7, LOW);
  delayMicroseconds(2);
  digitalWrite(7, HIGH);
  delayMicroseconds(10);
  digitalWrite(7, LOW);
  unsigned long echo = pulseIn(2, HIGH, 30000UL);
  if (echo == 0) {
    digitalWrite(8, LOW);
    Serial.println("No echo");
    delay(100);
    return;
  }
  int reading = echo / 58;"""
        elif digital:
            wire("input", "OUT" if sensor == "pir" else "DO", "uno", "D2")
            setup = "  pinMode(2, INPUT);\n"
            read = "  int reading = digitalRead(2);"
        else:
            wire("input", "2" if ldr else "AO", "uno", "A0", "analog")
            read = "  int reading = analogRead(A0);"
    wire("uno", "D8", "res", "1")
    wire("res", "2", "led", "Anode")
    wire("led", "Cathode", "uno", "GND", "ground")
    loop = ("""  digitalWrite(8, HIGH);
  delay(LIMIT);
  digitalWrite(8, LOW);
  delay(LIMIT);""" if timer else f"""{read}
  Serial.println(reading);
  digitalWrite(8, reading {op} LIMIT ? HIGH : LOW);
  delay(200);""")
    code = f"""// {title} | Arduino Uno R3 | educational prototype
// Verify part variants and wiring before connecting hardware.
const int LIMIT = {limit}; // {units}

void setup() {{
  Serial.begin(9600);
{setup}  pinMode(8, OUTPUT);
}}

void loop() {{
{loop}
}}
"""
    assembly = [dict(id=n["id"], component_id=n["component_id"], label=n["label"],
                     type="board" if n["id"] == "uno" else "sensor" if n["id"] == "input" else "passive",
                     x=(i % 3)*1.95, y=(i // 3)*1.55, z=0, rotation=0)
                for i, n in enumerate(sorted(nodes, key=lambda n: n["x"]))]
    return dict(title=title, goal=goal, board=BOARD, sensor=sensor, op=op, limit=limit,
                minimum=minimum, maximum=maximum, units=units, code=code,
                circuit=dict(nodes=nodes, edges=edges, zoom=.72),
                assembly=dict(objects=assembly, settings={}),
                supplies=["1 × USB data cable and computer", "1 × breadboard", f"{len(edges)} × jumper wires (allow spares)"],
                review="Assumes compatible 5 V modules. Verify each part’s pinout, signal levels, supply and current requirements with an instructor. Compile for Uno R3 and test each part separately. Classroom indicator only, never a safety alarm.")



def combine(titles, mode):
    """Merge the input branches of existing recipes onto one board and indicator."""
    parts = [plan(Request(idea=t)) for t in titles]
    nodes, edges, inputs, setup, loop = [], [], [], [], []
    board_pins = {}
    for index, part in enumerate(parts):
        circuit = part["circuit"]
        sensor = part["sensor"]
        digital = sensor in ("pir", "flame", "hc-sr04")
        pin = f"D{index + 2}" if digital else f"A{index}"
        remap = {"D2": pin, "A0": pin}
        ids = {"input": f"input{index}", "divider": f"divider{index}"}
        for node in circuit["nodes"]:
            key = node["id"]
            if key == "uno":
                for item in node["pins"]:
                    name = remap.get(item["id"], item["id"])
                    board_pins[name] = dict(item, id=name, name=name)
            if key in ids:
                node.update(id=ids[key], y=30 + index * 215)
                if key == "divider":
                    node.update(x=300, y=470)
            elif index:
                continue
            nodes.append(node)
        for edge in circuit["edges"]:
            if index and not {edge["source"], edge["target"]}.intersection(ids):
                continue
            for end in ("source", "target"):
                if edge[end] == "uno":
                    key = end + "_pin"
                    edge[key] = remap.get(edge[key], edge[key])
                edge[end] = ids.get(edge[end], edge[end])
            edges.append(dict(edge, id=f"w{len(edges)}"))
        spec = {k: part[k] for k in ("title", "op", "limit", "units", "minimum", "maximum")}
        inputs.append(dict(spec, pin=pin))
        if digital:
            setup.append(f"  pinMode({pin[1:]}, INPUT);")
        if sensor == "hc-sr04":
            setup.append("  pinMode(7, OUTPUT);")
            loop.extend(["  digitalWrite(7, LOW);", "  delayMicroseconds(2);",
                         "  digitalWrite(7, HIGH);", "  delayMicroseconds(10);",
                         "  digitalWrite(7, LOW);",
                         f"  unsigned long echo = pulseIn({pin[1:]}, HIGH, 30000UL);"])
            expression = "echo ? int(echo / 58) : -1"
        else:
            expression = f"digitalRead({pin[1:]})" if digital else f"analogRead({pin})"
        name = f"sample{index}"
        valid = f"{name} >= 2 && " if sensor == "hc-sr04" else ""
        loop.extend([f"  // {part['title']} ({pin}, {part['units']})",
                     f"  int {name} = {expression};",
                     f"  bool hit{index} = {valid}{name} {part['op']} {part['limit']};"])
    next(n for n in nodes if n["id"] == "uno")["pins"] = list(board_pins.values())
    joiner = " || " if mode == "any" else " && "
    condition = joiner.join(f"hit{i}" for i in range(len(inputs)))
    code = "\n".join(["// Uno R3 classroom logic example. Verify thresholds and wiring.",
                      "void setup() {", *setup, "  pinMode(8, OUTPUT);", "}", "",
                      "void loop() {", *loop, f"  digitalWrite(8, ({condition}) ? HIGH : LOW);",
                      "  delay(200);", "}", ""])
    assembly = [dict(id=n["id"], component_id=n["component_id"], label=n["label"],
                     type="board" if n["id"] == "uno" else "sensor" if n["id"].startswith("input") else "passive",
                     x=(i % 3)*2.4, y=(i // 3)*2, z=0, rotation=0) for i, n in enumerate(nodes)]
    rules = "; ".join(f"{s['title']} ({s['pin']}) {s['op']} {s['limit']} {s['units']}" for s in inputs)
    return dict(title=combined_request(titles, mode).idea, board=BOARD, sensor="combined",
                mode=mode, inputs=inputs, code=code,
                goal=f"Turn on the D8 LED when {mode} of these conditions hold. {rules}.",
                circuit=dict(nodes=nodes, edges=edges, zoom=.58),
                assembly=dict(objects=assembly, settings={}),
                supplies=parts[0]["supplies"][:2] + [f"{len(edges)} jumper connections"],
                review="Use only as a logic example. Check total supply current and calibrate each input. " + parts[0]["review"])
