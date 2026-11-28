(function (global) {
  const produceNames = {
    tomato: { gu: "ટામેટાં", hi: "टमाटर", mr: "टोमॅटो", pa: "ਟਮਾਟਰ", ta: "தக்காளி", te: "టమాటాలు" },
    tomatoes: { gu: "ટામેટાં", hi: "टमाटर", mr: "टोमॅटो", pa: "ਟਮਾਟਰ", ta: "தக்காளி", te: "టమాటాలు" },
    onion: { gu: "ડુંગળી", hi: "प्याज़", mr: "कांदा", pa: "ਪਿਆਜ਼", ta: "வெங்காயம்", te: "ఉల్లిపాయలు" },
    onions: { gu: "ડુંગળી", hi: "प्याज़", mr: "कांदा", pa: "ਪਿਆਜ਼", ta: "வெங்காயம்", te: "ఉల్లిపాయలు" },
    potato: { gu: "બટાકા", hi: "आलू", mr: "बटाटे", pa: "ਆਲੂ", ta: "உருளைக்கிழங்கு", te: "బంగాళాదుంపలు" },
    potatoes: { gu: "બટાકા", hi: "आलू", mr: "बटाटे", pa: "ਆਲੂ", ta: "உருளைக்கிழங்கு", te: "బంగాళాదుంపలు" },
    brinjal: { gu: "રીંગણ", hi: "बैंगन", mr: "वांगी", pa: "ਬੈਂਗਣ", ta: "கத்தரிக்காய்", te: "వంకాయ" },
    eggplant: { gu: "રીંગણ", hi: "बैंगन", mr: "वांगी", pa: "ਬੈਂਗਣ", ta: "கத்தரிக்காய்", te: "వంకాయ" },
    okra: { gu: "ભીંડા", hi: "भिंडी", mr: "भेंडी", pa: "ਭਿੰਡੀ", ta: "வெண்டைக்காய்", te: "బెండకాయ" },
    ladyfinger: { gu: "ભીંડા", hi: "भिंडी", mr: "भेंडी", pa: "ਭਿੰਡੀ", ta: "வெண்டைக்காய்", te: "బెండకాయ" },
    chilli: { gu: "મરચાં", hi: "मिर्च", mr: "मिरची", pa: "ਮਿਰਚ", ta: "மிளகாய்", te: "మిరపకాయలు" },
    chili: { gu: "મરચાં", hi: "मिर्च", mr: "मिरची", pa: "ਮਿਰਚ", ta: "மிளகாய்", te: "మిరపకాయలు" },
    cauliflower: { gu: "ફૂલકોબી", hi: "फूलगोभी", mr: "फुलकोबी", pa: "ਫੁੱਲ ਗੋਭੀ", ta: "காலிஃபிளவர்", te: "కాలీఫ్లవర్" },
    cabbage: { gu: "કોબી", hi: "पत्ता गोभी", mr: "कोबी", pa: "ਬੰਦ ਗੋਭੀ", ta: "முட்டைக்கோஸ்", te: "క్యాబేజీ" },
    carrot: { gu: "ગાજર", hi: "गाजर", mr: "गाजर", pa: "ਗਾਜਰ", ta: "கேரட்", te: "క్యారెట్" },
    mango: { gu: "કેરી", hi: "आम", mr: "आंबा", pa: "ਅੰਬ", ta: "மாம்பழம்", te: "మామిడి" },
    banana: { gu: "કેળાં", hi: "केला", mr: "केळी", pa: "ਕੇਲਾ", ta: "வாழைப்பழம்", te: "అరటిపండ్లు" },
    apple: { gu: "સફરજન", hi: "सेब", mr: "सफरचंद", pa: "ਸੇਬ", ta: "ஆப்பிள்", te: "ఆపిల్" },
    orange: { gu: "નારંગી", hi: "संतरा", mr: "संत्रे", pa: "ਸੰਤਰਾ", ta: "ஆரஞ்சு", te: "నారింజ" },
    grapes: { gu: "દ્રાક્ષ", hi: "अंगूर", mr: "द्राक्षे", pa: "ਅੰਗੂਰ", ta: "திராட்சை", te: "ద్రాక్ష" },
    wheat: { gu: "ઘઉં", hi: "गेहूँ", mr: "गहू", pa: "ਕਣਕ", ta: "கோதுமை", te: "గోధుమలు" },
    rice: { gu: "ચોખા", hi: "चावल", mr: "तांदूळ", pa: "ਚੌਲ", ta: "அரிசி", te: "బియ్యం" },
    cotton: { gu: "કપાસ", hi: "कपास", mr: "कापूस", pa: "ਕਪਾਹ", ta: "பருத்தி", te: "పత్తి" },
    vegetables: { gu: "શાકભાજી", hi: "सब्ज़ियाँ", mr: "भाज्या", pa: "ਸਬਜ਼ੀਆਂ", ta: "காய்கறிகள்", te: "కూరగాయలు" },
    groundnut: { gu: "મગફળી", hi: "मूँगफली", mr: "भुईमूग", pa: "ਮੂੰਗਫਲੀ", ta: "நிலக்கடலை", te: "వేరుశెనగ" },
    maize: { gu: "મકાઈ", hi: "मक्का", mr: "मका", pa: "ਮੱਕੀ", ta: "மக்காச்சோளம்", te: "మొక్కజొన్న" },
    corn: { gu: "મકાઈ", hi: "मक्का", mr: "मका", pa: "ਮੱਕੀ", ta: "மக்காச்சோளம்", te: "మొక్కజొన్న" }
  };
  const sampleLabels = { gu: "નમૂનો", hi: "नमूना", mr: "नमुना", pa: "ਨਮੂਨਾ", ta: "மாதிரி", te: "నమూనా" };
  const placeNames = {
    anand: { gu: "આણંદ", hi: "आनंद", mr: "आनंद", pa: "ਆਨੰਦ", ta: "ஆனந்த்", te: "ఆనంద్" },
    gujarat: { gu: "ગુજરાત", hi: "गुजरात", mr: "गुजरात", pa: "ਗੁਜਰਾਤ", ta: "குஜராத்", te: "గుజరాత్" },
    ahmedabad: { gu: "અમદાવાદ", hi: "अहमदाबाद", mr: "अहमदाबाद", pa: "ਅਹਿਮਦਾਬਾਦ", ta: "அகமதாபாத்", te: "అహ్మదాబాద్" },
    vadodara: { gu: "વડોદરા", hi: "वडोदरा", mr: "वडोदरा", pa: "ਵਡੋਦਰਾ", ta: "வதோதரா", te: "వడోదరా" },
    baroda: { gu: "વડોદરા", hi: "वडोदरा", mr: "वडोदरा", pa: "ਵਡੋਦਰਾ", ta: "வதோதரா", te: "వడోదరా" },
    surat: { gu: "સુરત", hi: "सूरत", mr: "सुरत", pa: "ਸੂਰਤ", ta: "சூரத்", te: "సూరత్" },
    rajkot: { gu: "રાજકોટ", hi: "राजकोट", mr: "राजकोट", pa: "ਰਾਜਕੋਟ", ta: "ராஜ்கோட்", te: "రాజ్‌కోట్" },
    maharashtra: { gu: "મહારાષ્ટ્ર", hi: "महाराष्ट्र", mr: "महाराष्ट्र", pa: "ਮਹਾਰਾਸ਼ਟਰ", ta: "மகாராஷ்டிரா", te: "మహారాష్ట్ర" },
    mumbai: { gu: "મુંબઈ", hi: "मुंबई", mr: "मुंबई", pa: "ਮੁੰਬਈ", ta: "மும்பை", te: "ముంబై" },
    pune: { gu: "પુણે", hi: "पुणे", mr: "पुणे", pa: "ਪੁਣੇ", ta: "புனே", te: "పూణే" },
    delhi: { gu: "દિલ્હી", hi: "दिल्ली", mr: "दिल्ली", pa: "ਦਿੱਲੀ", ta: "டெல்லி", te: "ఢిల్లీ" },
    karnataka: { gu: "કર્ણાટક", hi: "कर्नाटक", mr: "कर्नाटक", pa: "ਕਰਨਾਟਕ", ta: "கர்நாடகா", te: "కర్ణాటక" },
    bengaluru: { gu: "બેંગલુરુ", hi: "बेंगलुरु", mr: "बंगळुरू", pa: "ਬੈਂਗਲੁਰੂ", ta: "பெங்களூரு", te: "బెంగళూరు" },
    bangalore: { gu: "બેંગલુરુ", hi: "बेंगलुरु", mr: "बंगळुरू", pa: "ਬੈਂਗਲੁਰੂ", ta: "பெங்களூரு", te: "బెంగళూరు" },
    "tamil nadu": { gu: "તમિલનાડુ", hi: "तमिलनाडु", mr: "तामिळनाडू", pa: "ਤਮਿਲਨਾਡੂ", ta: "தமிழ்நாடு", te: "తమిళనాడు" },
    chennai: { gu: "ચેન્નઈ", hi: "चेन्नई", mr: "चेन्नई", pa: "ਚੇਨਈ", ta: "சென்னை", te: "చెన్నై" },
    telangana: { gu: "તેલંગાણા", hi: "तेलंगाना", mr: "तेलंगणा", pa: "ਤੇਲੰਗਾਨਾ", ta: "தெலங்கானா", te: "తెలంగాణ" },
    hyderabad: { gu: "હૈદરાબાદ", hi: "हैदराबाद", mr: "हैदराबाद", pa: "ਹੈਦਰਾਬਾਦ", ta: "ஹைதராபாத்", te: "హైదరాబాద్" },
    "west bengal": { gu: "પશ્ચિમ બંગાળ", hi: "पश्चिम बंगाल", mr: "पश्चिम बंगाल", pa: "ਪੱਛਮੀ ਬੰਗਾਲ", ta: "மேற்கு வங்காளம்", te: "పశ్చిమ బెంగాల్" },
    kolkata: { gu: "કોલકાતા", hi: "कोलकाता", mr: "कोलकाता", pa: "ਕੋਲਕਾਤਾ", ta: "கொல்கத்தா", te: "కోల్‌కతా" },
    rajasthan: { gu: "રાજસ્થાન", hi: "राजस्थान", mr: "राजस्थान", pa: "ਰਾਜਸਥਾਨ", ta: "ராஜஸ்தான்", te: "రాజస్థాన్" },
    jaipur: { gu: "જયપુર", hi: "जयपुर", mr: "जयपूर", pa: "ਜੈਪੁਰ", ta: "ஜெய்ப்பூர்", te: "జైపూర్" },
    punjab: { gu: "પંજાબ", hi: "पंजाब", mr: "पंजाब", pa: "ਪੰਜਾਬ", ta: "பஞ்சாப்", te: "పంజాబ్" },
    ludhiana: { gu: "લુધિયાણા", hi: "लुधियाना", mr: "लुधियाना", pa: "ਲੁਧਿਆਣਾ", ta: "லூதியானா", te: "లూధియానా" },
    amritsar: { gu: "અમૃતસર", hi: "अमृतसर", mr: "अमृतसर", pa: "ਅੰਮ੍ਰਿਤਸਰ", ta: "அமிர்தசரஸ்", te: "అమృత్‌సర్" },
    india: { gu: "ભારત", hi: "भारत", mr: "भारत", pa: "ਭਾਰਤ", ta: "இந்தியா", te: "భారతదేశం" }
  };

  function localizeProduceName(value, language) {
    const original = String(value || "").trim();
    if (!original || language === "en") return original;
    const sample = original.match(/\s*\((test|demo)\)\s*$/i);
    const base = (sample ? original.slice(0, sample.index) : original).trim();
    const translation = produceNames[base.toLocaleLowerCase()]?.[language];
    if (!translation) return original;
    const suffix = sample ? ` (${sampleLabels[language] || sample[1]})` : "";
    return `${translation}${suffix}`;
  }

  function localizePlace(value, language) {
    const original = String(value || "");
    if (!original || language === "en") return original;
    return original.replace(/[^,\/]+/g, segment => {
      const trimmed = segment.trim();
      const translation = placeNames[trimmed.toLocaleLowerCase()]?.[language];
      return translation ? segment.replace(trimmed, translation) : segment;
    });
  }

  function fallbackPhoto(name) {
    const normalized = String(name || "").toLocaleLowerCase();
    if (normalized.includes("tomato")) return "/assets/tomatoes.jpg";
    if (normalized.includes("mango")) return "/assets/mangoes.jpg";
    if (normalized.includes("chilli") || normalized.includes("chili")) return "/assets/chillies.jpg";
    return "/assets/farm-field.jpg";
  }

  global.marketLocalization = { localizeProduceName, localizePlace, fallbackPhoto };
})(window);
