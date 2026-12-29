// Decide from this turn, leaving ambiguous or unfamiliar languages to Gemini.
function detectChatLanguage(text) {
  const words = text.replace(/```[\s\S]*?```|`[^`]*`|https?:\/\/\S+/g, ' ').toLowerCase();
  const request = words.match(
    /\b(?:reply|answer|speak|respond|explain|translate)\s+(?:to me\s+)?(?:in|into)\s+(tamil|english|th?anglish)\b|\b(tamil|english|th?anglish)[ -]?la\s+(?:soll|pes|reply|explain)/,
  );
  if (request) return { tamil: 'ta', english: 'en' }[request[1] || request[2]] || 'tanglish';
  if (/தமிழில்|தமிழ்ல/.test(words)) return 'ta';
  if (/\b(?:translate|translation)\b|மொழிபெயர்/.test(words)) return 'auto';
  if (/[\u0b80-\u0bff]/.test(words)) return 'ta';
  if (
    /\b(?:vanak+am|ep+ad[iy]|ep+di|en+na|ennaku|enakku|enaku|naan|naanga|nee|neenga|unga|ungalukku|unakku|enga|ethuku|edhukku|yenna|yepdi|oru|indha|intha|andha|antha|idhu|ithu|adhu|athu|ennaala|iruk\w*|irukk\w*|venum|venam|vendum|venumnu|soll\w*|solunga|pann\w*|panr\w*|puriy\w*|aagum|aachu|illa|ille|kudunga|kodunga|mudiyuma|romba|nalla|nanri|nandri|pesunga|theriyala|tharunga|konjam|seri)\b/i.test(
      words,
    )
  )
    return 'tanglish';
  if (
    /^[\x00-\x7f\s]*$/.test(words) &&
    /\b(?:what|which|why|how|please|tell me|can you|give me|could you|explain|hello|i want|i need|suggest|ideas)\b/.test(
      words,
    )
  )
    return 'en';
  return 'auto';
}

// Small offline examples. Open-ended conversations always use the connected provider.
function offlineConversation(text, thread) {
  const q = text.toLowerCase().trim();
  const language = detectChatLanguage(text);
  const say = (en, ta, tanglish) =>
    language === 'ta' ? ta : language === 'tanglish' ? tanglish : en;
  const projects = [
    {
      name: 'Automatic night light',
      idea: say(
        'Night light — an LDR detects darkness and switches an LED on.',
        'தானியங்கி விளக்கு — வெளிச்சம் குறையும்போது LDR உதவியுடன் LED எரியும்.',
        'Night light — velicham koraiyumbodhu LDR use panni LED on pannalaam.',
      ),
      detail: say(
        'The LDR and a fixed resistor form a voltage divider. Cover the LDR and compare A0 with its reading in bright light. Pick a threshold between those readings.',
        'LDR மற்றும் மின்தடை சேர்ந்து ஒரு மின்னழுத்தப் பிரிப்பானாகச் செயல்படும். LDR-ஐ மூடியும் வெளிச்சத்தில் வைத்தும் A0 மதிப்பைப் பாருங்கள். இரண்டுக்கும் இடையில் ஒரு வரம்பைத் தேர்வு செய்யலாம்.',
        'LDR-um resistor-um serndhu voltage divider-aa work aagum. LDR-a moodiyum velichathula vechum A0 reading paarunga. Rendu reading-kum naduvula threshold set pannalaam.',
      ),
    },
    {
      name: 'Parking distance indicator',
      idea: say(
        'Parking indicator — an HC-SR04 lights an LED when an object gets close.',
        'பார்க்கிங் வழிகாட்டி — பொருள் அருகில் வந்தால் HC-SR04 அளக்கும் தூரத்தை வைத்து LED எரியும்.',
        'Parking indicator — object pakkathula vandha HC-SR04 distance reading vechu LED on pannalaam.',
      ),
      detail: say(
        'The HC-SR04 sends a sound pulse and times its echo. Divide the round-trip time by two to calculate one-way travel time. In the demo, try 15 cm and 30 cm with the default 20 cm limit.',
        'HC-SR04 ஒலி அலை அனுப்பி, எதிரொலி திரும்ப எவ்வளவு நேரம் ஆகிறது என்று அளக்கும். ஒலி போய்த் திரும்புவதால் நேரத்தை இரண்டால் வகுக்கிறோம். 20 செ.மீ. வரம்பில் 15 மற்றும் 30 செ.மீ. வைத்து LED எப்படி மாறுகிறது என்று பாருங்கள்.',
        'HC-SR04 sound pulse anuppum. Echo thirumbi vara time-a measure pannum. Sound poi thirumbi varradhaala time-a rendala divide pannuvom. Demo-la 20 cm limit vechu 15 cm, 30 cm try pannunga.',
      ),
    },
    {
      name: 'Motion detector',
      idea: say(
        'Motion detector — a PIR sensor switches on an LED when someone moves.',
        'இயக்க உணரி — யாராவது நகரும்போது PIR உணரி மூலம் LED எரியும்.',
        'Motion detector — yaaravadhu move aana PIR sensor moolama LED on aagum.',
      ),
      detail: say(
        'A PIR sensor detects changes in infrared radiation. Try changing the simulated output from 0 to 1. The LED should turn on at 1.',
        'PIR உணரி அகச்சிவப்புக் கதிர்வீச்சில் ஏற்படும் மாற்றங்களைக் கண்டறியும். சிமுலேஷனில் 0-லிருந்து 1-க்கு மாற்றிப் பாருங்கள். LED எரியும்.',
        'PIR sensor infrared radiation-la vara change-a detect pannum. Simulation-la 0-lendhu 1-ku maathi paarunga. LED on aagum.',
      ),
    },
  ];
  if (/^(?:வணக்கம்|ஹாய்|vanak+am|epp?adi iruk\w*|ep+di iruk\w*)[!?. ]*$/.test(q))
    return {
      text: say(
        'Hi! How can I help?',
        'வணக்கம்! எப்படி இருக்கீங்க? என்ன உதவி வேண்டும்?',
        'Vanakkam! Nalla irukken. Neenga epdi irukkeenga?',
      ),
    };
  if (
    /(?:ece|projects?|ப்ராஜெக்ட்|புராஜெக்ட்|திட்ட)/.test(q) &&
    /(?:ideas?|suggest|topics?|யோசனை|ஐடியா|பரிந்துரை|தலைப்பு)/.test(q)
  ) {
    return {
      text:
        projects.map((p, i) => i + 1 + '. ' + p.idea).join('\n\n') +
        '\n\n' +
        say(
          'I’d start with the night light. You can test it just by covering the sensor. Which one interests you?',
          'முதலில் தானியங்கி விளக்கை முயற்சி செய்யலாம். உணரியை கையால் மூடியே சோதிக்க முடியும். இதில் எது உங்களுக்குப் பிடிக்கிறது?',
          'Night light-la start pannalaam. Sensor-a kaiyaala moodiye test pannalaam. Idhula edhu ungalukku pidichirukku?',
        ),
      ideaList: true,
      choices: projects.map((p) => p.name),
    };
  }
  const previous = thread.messages.at(-2);
  let topic = -1;
  if (previous?.ideaList)
    topic = [
      /\b(first|1|1st|onnu)\b|முதல்/,
      /\b(second|2|2nd|rendu)\b|இரண்டா/,
      /\b(third|3|3rd|moonu)\b|மூன்றா/,
    ].findIndex((r) => r.test(q));
  if (topic < 0 && /how|why|explain|ep+di|eppadi|enna|doubt|எப்படி|என்ன|சந்தேகம்/.test(q)) {
    topic = [
      /ldr|night light|தானியங்கி விளக்கு/,
      /parking|hc-sr04|ultrasonic|பார்க்கிங்/,
      /\bpir\b|motion detector|இயக்க உணரி/,
    ].findIndex((r) => r.test(q));
    if (topic < 0 && /it work|adhu|idhu|அது|இது/.test(q))
      topic = previous?.topic ?? projects.findIndex((p) => p.name === thread.draft?.title);
  }
  if (topic >= 0) return { text: projects[topic].detail, topic, choices: [projects[topic].name] };
  if (
    /^(?:i have (?:a |one )?doubt|எனக்கு (?:ஒரு )?சந்தேகம்|enak+u (?:oru )?doubt)(?: iruk\w*)?[.!? ]*$/.test(
      q,
    )
  )
    return {
      text: say(
        'What’s confusing you? Share the part or the line of code and we can go through it.',
        'எந்தப் பகுதியில் சந்தேகம்? அந்தப் பகுதியைச் சொல்லுங்க, சேர்ந்து பார்க்கலாம்.',
        'Endha part-la doubt? Sollunga, serndhu paakalaam.',
      ),
    };
  return null;
}
