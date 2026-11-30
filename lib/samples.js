'use strict';
/*
 * Fictional demo scenarios with PREWRITTEN extraction results.
 * Used only for "Demo mode" when no live AI service is configured.
 * Every item carries an `evidence` quote that must appear verbatim in the
 * transcript; tests enforce this so the mock data obeys the same rule as live output.
 * No real patient data. Marathi/Hindi wording should be reviewed by a native speaker.
 */

const SAMPLES = [
  {
    id: 'clear-hindi',
    title: {
      en: 'Clear instructions (Hindi)',
      hi: 'साफ़ निर्देश (हिंदी)',
      mr: 'स्पष्ट सूचना (हिंदी)'
    },
    transcript:
      'Doctor ne bola subah aur raat khane ke baad ek tablet leni hai, paanch din tak. Garam paani peena hai aur aaram karna hai. Paanch din baad dobara dikhana hai.',
    items: [
      {
        category: 'medicines', status: 'remembered',
        evidence: 'subah aur raat khane ke baad ek tablet leni hai, paanch din tak',
        text: {
          en: 'One tablet in the morning and at night, after food, for five days.',
          hi: 'सुबह और रात खाने के बाद एक गोली, पाँच दिन तक।',
          mr: 'सकाळी आणि रात्री जेवणानंतर एक गोळी, पाच दिवस.'
        }
      },
      {
        category: 'food', status: 'remembered',
        evidence: 'Garam paani peena hai',
        text: { en: 'Drink warm water.', hi: 'गरम पानी पीना है।', mr: 'गरम पाणी प्यायचे आहे.' }
      },
      {
        category: 'rest', status: 'remembered',
        evidence: 'aaram karna hai',
        text: { en: 'Rest.', hi: 'आराम करना है।', mr: 'आराम करायचा आहे.' }
      },
      {
        category: 'followup', status: 'remembered',
        evidence: 'Paanch din baad dobara dikhana hai',
        text: {
          en: 'See the doctor again after five days.',
          hi: 'पाँच दिन बाद दोबारा दिखाना है।',
          mr: 'पाच दिवसांनी पुन्हा दाखवायचे आहे.'
        }
      }
    ]
  },
  {
    id: 'forgotten-foods',
    title: {
      en: 'Forgot which foods to avoid (Hindi + English)',
      hi: 'कौन से खाद्य पदार्थ टालने हैं, याद नहीं (हिंदी + English)',
      mr: 'कोणते पदार्थ टाळायचे ते आठवत नाही (हिंदी + English)'
    },
    transcript:
      'Doctor ne bola tha subah wali tablet leni hai, aur kuch foods avoid karne hain, lekin mujhe yaad nahi kaunse.',
    items: [
      {
        category: 'medicines', status: 'remembered',
        evidence: 'subah wali tablet leni hai',
        text: {
          en: 'A tablet to be taken in the morning.',
          hi: 'सुबह वाली गोली लेनी है।',
          mr: 'सकाळची गोळी घ्यायची आहे.'
        }
      },
      {
        category: 'food', status: 'unclear',
        evidence: 'kuch foods avoid karne hain, lekin mujhe yaad nahi kaunse',
        text: {
          en: 'Told to avoid some foods.',
          hi: 'कुछ खाने की चीज़ें न खाने को कहा गया था।',
          mr: 'काही पदार्थ टाळायला सांगितले होते.'
        },
        missing_detail: {
          en: 'Which foods to avoid is not remembered.',
          hi: 'कौन सी चीज़ें, यह याद नहीं है।',
          mr: 'कोणते पदार्थ, हे आठवत नाही.'
        },
        clinic_question: {
          en: 'Which foods should I avoid?',
          hi: 'मुझे कौन से खाद्य पदार्थ नहीं खाने चाहिए?',
          mr: 'मी कोणते पदार्थ टाळावेत?'
        }
      }
    ]
  },
  {
    id: 'before-after-food',
    title: {
      en: 'Unsure: before or after food',
      hi: 'याद नहीं: खाने से पहले या बाद में',
      mr: 'आठवत नाही: जेवणापूर्वी की नंतर'
    },
    transcript: 'Tablet subah leni hai, lekin khane se pehle ya baad yaad nahi.',
    items: [
      {
        category: 'medicines', status: 'remembered',
        evidence: 'Tablet subah leni hai',
        text: { en: 'A tablet in the morning.', hi: 'सुबह एक गोली लेनी है।', mr: 'सकाळी एक गोळी घ्यायची आहे.' }
      },
      {
        category: 'medicines', status: 'unclear',
        evidence: 'khane se pehle ya baad yaad nahi',
        text: {
          en: 'Whether to take the tablet before or after food.',
          hi: 'गोली खाने से पहले लेनी है या बाद में।',
          mr: 'गोळी जेवणापूर्वी घ्यायची की नंतर.'
        },
        missing_detail: {
          en: 'Before or after food is not remembered.',
          hi: 'खाने से पहले या बाद में, यह याद नहीं है।',
          mr: 'जेवणापूर्वी की नंतर, हे आठवत नाही.'
        },
        clinic_question: {
          en: 'Should I take the morning tablet before or after food?',
          hi: 'क्या मुझे सुबह की गोली खाने से पहले लेनी है या बाद में?',
          mr: 'सकाळची गोळी जेवणापूर्वी घ्यायची की नंतर?'
        }
      }
    ]
  }
];

const LANGS = ['en', 'hi', 'mr'];

function pick(obj, lang) {
  if (obj == null) return undefined;
  return obj[lang] || obj.en;
}

/** Resolve a sample's prewritten items into a single language. */
function resolveItems(sample, lang) {
  return sample.items.map((it) => {
    const out = {
      category: it.category,
      status: it.status,
      text: pick(it.text, lang),
      evidence: it.evidence
    };
    if (it.missing_detail) out.missing_detail = pick(it.missing_detail, lang);
    if (it.clinic_question) out.clinic_question = pick(it.clinic_question, lang);
    return out;
  });
}

function normalizeTranscript(s) {
  return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Find a sample whose transcript exactly matches (ignoring case and spacing). */
function findSampleByTranscript(transcript) {
  const t = normalizeTranscript(transcript);
  return SAMPLES.find((s) => normalizeTranscript(s.transcript) === t) || null;
}

function listSamples(lang) {
  return SAMPLES.map((s) => ({ id: s.id, title: pick(s.title, lang), transcript: s.transcript }));
}

module.exports = { SAMPLES, LANGS, resolveItems, findSampleByTranscript, listSamples, pick };
