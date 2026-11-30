/*
 * Basic, rule-based urgent-symptom trigger shared by the server and the browser.
 *
 * This is NOT an emergency detector. It is a fixed list of phrases in English,
 * Hinglish, Hindi and Marathi. It will miss symptoms, misread speech, and will
 * also fire when someone merely repeats a warning the doctor gave ("if chest
 * pain comes, call me"). The message it triggers is written for that case.
 * No language model is involved in this decision.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SmaranEmergency = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var PHRASES = [
    // English
    'chest pain', 'pain in my chest', 'pain in the chest',
    'difficulty breathing', 'trouble breathing', 'difficulty in breathing',
    "can't breathe", 'cannot breathe', 'short of breath', 'breathlessness',
    'heavy bleeding', 'bleeding a lot', 'bleeding heavily',
    'fainted', 'fainting', 'passed out', 'unconscious', 'seizure',
    // Hinglish / Marathi in Latin script
    'seene mein dard', 'seene me dard', 'chhati mein dard', 'chhati me dard',
    'chhatit dukh', 'chhatit vedna',
    'saans lene mein takleef', 'saans lene me takleef', 'saans lene mein dikkat',
    'saans phool', 'shwas ghenyas tras', 'shwas ghenyas', 'dam lagat',
    'bahut khoon', 'khoon bahut', 'khup rakt', 'khoon band nahi',
    'behosh', 'beshuddh', 'bhaan haralo',
    // Devanagari (Hindi / Marathi)
    'सीने में दर्द', 'सीने मे दर्द',
    'छातीत दुख', 'छातीत वेदना', 'छातीत दुखत',
    'सांस लेने में तकलीफ', 'सांस लेने में दिक्कत', 'साँस लेने में तकलीफ', 'सांस फूल', 'साँस फूल',
    'श्वास घेण्यास त्रास', 'श्वास घेताना त्रास', 'दम लागत',
    'बहुत खून', 'खूप रक्त', 'खूप रक्तस्राव',
    'बेहोश', 'बेशुद्ध'
  ];

  var MESSAGES = {
    en: 'You mentioned something that can be urgent. If you, or someone with you, is having this right now, call 112 or contact your doctor immediately. Smaran cannot detect emergencies.',
    hi: 'आपने कुछ ऐसा बताया जो ज़रूरी हो सकता है। अगर यह आपको, या आपके साथ किसी को अभी हो रहा है, तो तुरंत 112 पर कॉल करें या अपने डॉक्टर से संपर्क करें। Smaran आपात स्थिति की पहचान नहीं कर सकता।',
    mr: 'तुम्ही असे काही सांगितले जे तातडीचे असू शकते. जर हे तुम्हाला किंवा तुमच्यासोबत असलेल्या व्यक्तीला आत्ता होत असेल, तर लगेच 112 वर कॉल करा किंवा तुमच्या डॉक्टरांशी संपर्क साधा. Smaran आपत्कालीन स्थिती ओळखू शकत नाही.'
  };

  function normalize(s) {
    return String(s == null ? '' : s).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
  }

  function detect(text) {
    var t = normalize(text);
    var out = [];
    for (var i = 0; i < PHRASES.length; i++) {
      if (t.indexOf(PHRASES[i]) !== -1) out.push(PHRASES[i]);
    }
    return out;
  }

  return { PHRASES: PHRASES, MESSAGES: MESSAGES, detect: detect };
});
