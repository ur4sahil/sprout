// The Hindi word list for levels 1 to 5 (plan section 22). Every word is everyday spoken Hindi of a
// North Indian family (पानी, not जल; किताब, not पुस्तक), written in its standard spelling.
// `say` follows the scheme in say.ts. `en` is for grown-up pages only: a child never sees English.
// `emoji` names the word's picture (drawn by Art from the Fluent set); null means there is no picture
// that shows this word and nothing else, so the word is never used in a picture question.
// The kinship words have no picture on purpose: no drawing can tell दादी from नानी.

export type Gender = 'm' | 'f';
export type WordKind = 'noun' | 'verb' | 'adjective' | 'other';
export type HindiLevel = 1 | 2 | 3 | 4 | 5;
export type Theme =
  | 'family'
  | 'food'
  | 'animals'
  | 'colours'
  | 'body'
  | 'home'
  | 'outside'
  | 'clothes'
  | 'nature'
  | 'actions'
  | 'describing'
  | 'everyday'
  | 'question'
  | 'numbers';

// One written form and how it is said.
export interface Form {
  hi: string;
  say: string;
}

// The forms of a verb a young child hears. No past forms: they bring ने and are left for later.
export interface VerbForms {
  stem: Form; // खा: the bare verb, as in खा रहा है
  tum: Form; // खाओ: said to a child or a friend
  aap: Form; // खाइए: said to a grown-up
  habitual: { m: Form; f: Form; mPl: Form }; // खाता, खाती, खाते (also the polite form for one grown-up)
  infinitive: Form; // खाना
}

export interface HindiWord {
  id: string;
  hi: string; // a verb's `hi` is its तुम command (खाओ), the form a child hears first
  say: string;
  en: string;
  gender: Gender | null; // every noun has one; null for everything else
  kind: WordKind;
  theme: Theme;
  emoji: string | null;
  level: HindiLevel;
  // Said differently from its spelling (see say.ts). Never offered as a decodable word without `sight`.
  irregular?: true;
  // An adjective that changes with its noun (बड़ा, बड़ी, बड़े). An adjective without `forms` never changes (लाल).
  forms?: { f: Form; mPl: Form };
  // A noun's plural, only where it is safe to use in a frame (केला, केले).
  plural?: Form;
  verb?: VerbForms;
}

type NounRow = [id: string, hi: string, say: string, en: string, gender: Gender, emoji: string | null, level: HindiLevel];

const NOUNS: Record<string, NounRow[]> = {
  family: [
    ['maa', 'माँ', 'maa~', 'mother', 'f', null, 1],
    ['papa', 'पापा', 'paa-paa', 'father', 'm', null, 1],
    ['dada', 'दादा', 'daa-daa', "father's father", 'm', null, 1],
    ['dadi', 'दादी', 'daa-dee', "father's mother", 'f', null, 1],
    ['nana', 'नाना', 'naa-naa', "mother's father", 'm', null, 1],
    ['nani', 'नानी', 'naa-nee', "mother's mother", 'f', null, 1],
    ['bhai', 'भाई', 'bhaa-ee', 'brother', 'm', null, 1],
    ['behen', 'बहन', 'be-hen', 'sister', 'f', null, 1],
    ['didi', 'दीदी', 'dee-dee', 'older sister', 'f', null, 1],
    ['bhaiya', 'भैया', 'bhai-yaa', 'older brother', 'm', null, 1],
    ['mama', 'मामा', 'maa-maa', "mother's brother", 'm', null, 1],
    ['mami', 'मामी', 'maa-mee', "mother's brother's wife", 'f', null, 2],
    ['mausi', 'मौसी', 'mau-see', "mother's sister", 'f', null, 1],
    ['chacha', 'चाचा', 'chaa-chaa', "father's younger brother", 'm', null, 1],
    ['chachi', 'चाची', 'chaa-chee', "father's younger brother's wife", 'f', null, 2],
    ['bua', 'बुआ', 'bu-aa', "father's sister", 'f', null, 1],
    ['tau', 'ताऊ', 'taa-oo', "father's older brother", 'm', null, 2],
    ['beta', 'बेटा', 'be-Taa', 'son', 'm', null, 2],
    ['beti', 'बेटी', 'be-Tee', 'daughter', 'f', null, 2],
    ['bachcha', 'बच्चा', 'bach-chaa', 'child, baby', 'm', '👶', 1],
    ['parivar', 'परिवार', 'pa-ri-vaar', 'family', 'm', null, 2],
    ['ladka', 'लड़का', "laR'-kaa", 'boy', 'm', '👦', 1],
    ['ladki', 'लड़की', "laR'-kee", 'girl', 'f', '👧', 1],
    ['aadmi', 'आदमी', "aad'-mee", 'man', 'm', '👨', 2],
    ['aurat', 'औरत', 'au-rat', 'woman', 'f', '👩', 2],
    ['dost', 'दोस्त', 'dost', 'friend', 'm', null, 2],
  ],
  food: [
    ['roti', 'रोटी', 'ro-Tee', 'roti (flat bread)', 'f', '🫓', 1],
    ['daal', 'दाल', 'daal', 'dal (lentils)', 'f', '🍲', 1],
    ['chaval', 'चावल', 'chaa-val', 'rice', 'm', '🍚', 1],
    ['doodh', 'दूध', 'doodh', 'milk', 'm', '🥛', 1],
    ['pani', 'पानी', 'paa-nee', 'water', 'm', '💧', 1],
    ['khana', 'खाना', 'khaa-naa', 'food, a meal', 'm', '🍛', 1],
    ['aam', 'आम', 'aam', 'mango', 'm', '🥭', 1],
    ['kela', 'केला', 'ke-laa', 'banana', 'm', '🍌', 1],
    ['seb', 'सेब', 'seb', 'apple', 'm', '🍎', 1],
    ['angoor', 'अंगूर', 'an-goor', 'grapes', 'm', '🍇', 1],
    ['santara', 'संतरा', "sant'-raa", 'orange', 'm', '🍊', 1],
    ['tarbooj', 'तरबूज', "tar'-booj", 'watermelon', 'm', '🍉', 2],
    ['aaloo', 'आलू', 'aa-loo', 'potato', 'm', '🥔', 1],
    ['tamatar', 'टमाटर', 'Ta-maa-Tar', 'tomato', 'm', '🍅', 1],
    ['gajar', 'गाजर', 'gaa-jar', 'carrot', 'f', '🥕', 1],
    ['pyaaz', 'प्याज़', 'pyaaz', 'onion', 'm', '🧅', 2],
    ['anda', 'अंडा', 'an-Daa', 'egg', 'm', '🥚', 1],
    ['chai', 'चाय', 'chaay', 'tea', 'f', '🍵', 1],
    ['mithai', 'मिठाई', 'mi-Thaa-ee', 'a sweet', 'f', '🍬', 1],
    ['namak', 'नमक', 'na-mak', 'salt', 'm', '🧂', 2],
    ['cheeni', 'चीनी', 'chee-nee', 'sugar', 'f', null, 2],
    ['dahi', 'दही', 'da-hee', 'yoghurt', 'm', null, 2],
    ['sabzi', 'सब्ज़ी', 'sab-zee', 'vegetables, a cooked vegetable dish', 'f', null, 2],
    ['makkhan', 'मक्खन', 'mak-khan', 'butter', 'm', '🧈', 2],
    ['shahad', 'शहद', 'she-hed', 'honey', 'm', '🍯', 3],
    ['neemboo', 'नींबू', 'nee~-boo', 'lemon', 'm', '🍋', 2],
    ['nariyal', 'नारियल', 'naa-ri-yal', 'coconut', 'm', '🥥', 3],
    ['mirch', 'मिर्च', 'mirch', 'chilli', 'f', '🌶️', 3],
    ['baingan', 'बैंगन', 'bai~-gan', 'aubergine (eggplant)', 'm', '🍆', 3],
    ['matar', 'मटर', 'ma-Tar', 'peas', 'f', '🫛', 3],
    ['phal', 'फल', 'phal', 'fruit', 'm', null, 2],
    ['laddoo', 'लड्डू', 'laD-Doo', 'laddoo (a round sweet)', 'm', null, 2],
    ['kheer', 'खीर', 'kheer', 'kheer (rice pudding)', 'f', null, 3],
    ['biskut', 'बिस्कुट', 'bis-kuT', 'biscuit, cookie', 'm', '🍪', 2],
    ['ras', 'रस', 'ras', 'juice', 'm', '🧃', 2],
    ['moongphali', 'मूँगफली', "moo~g'-pha-lee", 'peanut', 'f', '🥜', 3],
    ['makka', 'मक्का', 'mak-kaa', 'corn', 'm', '🌽', 3],
    ['kheera', 'खीरा', 'khee-raa', 'cucumber', 'm', '🥒', 3],
    ['anaar', 'अनार', 'a-naar', 'pomegranate', 'm', null, 3],
  ],
  animals: [
    ['kutta', 'कुत्ता', 'kut-taa', 'dog', 'm', '🐶', 1],
    ['billi', 'बिल्ली', 'bil-lee', 'cat', 'f', '🐱', 1],
    ['gaay', 'गाय', 'gaay', 'cow', 'f', '🐄', 1],
    ['ghoda', 'घोड़ा', 'gho-Raa', 'horse', 'm', '🐴', 1],
    ['haathi', 'हाथी', 'haa-thee', 'elephant', 'm', '🐘', 1],
    ['sher', 'शेर', 'sher', 'lion', 'm', '🦁', 1],
    ['bandar', 'बंदर', 'ban-dar', 'monkey', 'm', '🐒', 1],
    ['chidiya', 'चिड़िया', 'chi-Ri-yaa', 'bird', 'f', '🐦', 1],
    ['machhli', 'मछली', "machh'-lee", 'fish', 'f', '🐟', 1],
    ['tota', 'तोता', 'to-taa', 'parrot', 'm', '🦜', 1],
    ['mor', 'मोर', 'mor', 'peacock', 'm', '🦚', 1],
    ['bhaloo', 'भालू', 'bhaa-loo', 'bear', 'm', '🐻', 1],
    ['khargosh', 'खरगोश', "khar'-gosh", 'rabbit', 'm', '🐰', 1],
    ['chooha', 'चूहा', 'choo-haa', 'mouse', 'm', '🐭', 1],
    ['bakri', 'बकरी', "bak'-ree", 'goat', 'f', '🐐', 1],
    ['saanp', 'साँप', 'saa~p', 'snake', 'm', '🐍', 2],
    ['mendhak', 'मेंढक', 'me~-Dhak', 'frog', 'm', '🐸', 2],
    ['titli', 'तितली', "tit'-lee", 'butterfly', 'f', '🦋', 1],
    ['murga', 'मुर्गा', 'mur-gaa', 'rooster', 'm', '🐓', 2],
    ['battakh', 'बत्तख', 'bat-takh', 'duck', 'f', '🦆', 2],
    ['oont', 'ऊँट', 'oo~T', 'camel', 'm', '🐪', 2],
    ['hiran', 'हिरन', 'hi-ran', 'deer', 'm', '🦌', 2],
    ['baagh', 'बाघ', 'baagh', 'tiger', 'm', '🐯', 2],
    ['ulloo', 'उल्लू', 'ul-loo', 'owl', 'm', '🦉', 2],
    ['kachhua', 'कछुआ', 'ka-chhu-aa', 'tortoise', 'm', '🐢', 2],
    ['magarmachh', 'मगरमच्छ', "ma-gar'-machchh", 'crocodile', 'm', '🐊', 3],
    ['cheenti', 'चींटी', 'chee~-Tee', 'ant', 'f', '🐜', 2],
    ['makkhi', 'मक्खी', 'mak-khee', 'fly', 'f', '🪰', 3],
    ['machchhar', 'मच्छर', 'mach-chhar', 'mosquito', 'm', '🦟', 3],
    ['bhed', 'भेड़', 'bheR', 'sheep', 'f', '🐑', 3],
    ['gadha', 'गधा', 'ga-dhaa', 'donkey', 'm', '🫏', 2],
    ['kabootar', 'कबूतर', 'ka-boo-tar', 'pigeon', 'm', '🕊️', 2],
    ['madhumakkhi', 'मधुमक्खी', 'ma-dhu-mak-khee', 'bee', 'f', '🐝', 3],
    ['makdi', 'मकड़ी', "mak'-Ree", 'spider', 'f', '🕷️', 3],
    ['lomdi', 'लोमड़ी', "lom'-Ree", 'fox', 'f', '🦊', 3],
    ['gilahri', 'गिलहरी', 'gi-leh-ree', 'squirrel', 'f', '🐿️', 3],
    ['bail', 'बैल', 'bail', 'ox, bull', 'm', '🐂', 3],
    ['janvar', 'जानवर', "jaan'-var", 'animal', 'm', null, 2],
  ],
  colours: [['rang', 'रंग', 'rang', 'colour', 'm', '🎨', 1]],
  body: [
    ['sir', 'सिर', 'sir', 'head', 'm', null, 1],
    ['baal', 'बाल', 'baal', 'hair', 'm', null, 1],
    ['aankh', 'आँख', 'aa~kh', 'eye', 'f', '👁️', 1],
    ['naak', 'नाक', 'naak', 'nose', 'f', '👃', 1],
    ['kaan', 'कान', 'kaan', 'ear', 'm', '👂', 1],
    ['munh', 'मुँह', 'mu~h', 'mouth', 'm', '👄', 1],
    ['daant', 'दाँत', 'daa~t', 'tooth', 'm', '🦷', 1],
    ['jeebh', 'जीभ', 'jeebh', 'tongue', 'f', '👅', 2],
    ['haath', 'हाथ', 'haath', 'hand', 'm', '✋', 1],
    ['pair', 'पैर', 'pair', 'foot', 'm', '🦶', 1],
    ['taang', 'टाँग', 'Taa~g', 'leg', 'f', '🦵', 2],
    ['pet', 'पेट', 'peT', 'tummy', 'm', null, 1],
    ['ungli', 'उँगली', "u~g'-lee", 'finger', 'f', '☝️', 2],
    ['gala', 'गला', 'ga-laa', 'throat, neck', 'm', null, 3],
    ['kandha', 'कंधा', 'kan-dhaa', 'shoulder', 'm', null, 3],
    ['ghutna', 'घुटना', "ghuT'-naa", 'knee', 'm', null, 3],
    ['angootha', 'अँगूठा', 'a~-goo-Thaa', 'thumb', 'm', '👍', 3],
    ['dil', 'दिल', 'dil', 'heart', 'm', '❤️', 3],
    ['chehra', 'चेहरा', "cheh'-raa", 'face', 'm', null, 3],
    ['peeth', 'पीठ', 'peeTh', 'back', 'f', null, 3],
    ['haddi', 'हड्डी', 'haD-Dee', 'bone', 'f', '🦴', 3],
  ],
  home: [
    ['ghar', 'घर', 'ghar', 'house, home', 'm', '🏠', 1],
    ['darvaza', 'दरवाज़ा', "dar'-vaa-zaa", 'door', 'm', '🚪', 2],
    ['khidki', 'खिड़की', "khiR'-kee", 'window', 'f', '🪟', 2],
    ['kursi', 'कुर्सी', 'kur-see', 'chair', 'f', '🪑', 2],
    ['mez', 'मेज़', 'mez', 'table', 'f', null, 2],
    ['palang', 'पलंग', 'pa-lang', 'bed', 'm', '🛏️', 2],
    ['kitaab', 'किताब', 'ki-taab', 'book', 'f', '📖', 1],
    ['kalam', 'कलम', 'ka-lam', 'pen', 'f', '🖊️', 2],
    ['ghadi', 'घड़ी', 'gha-Ree', 'clock, watch', 'f', '⏰', 2],
    ['chaabi', 'चाबी', 'chaa-bee', 'key', 'f', '🔑', 2],
    ['tala', 'ताला', 'taa-laa', 'lock', 'm', '🔒', 2],
    ['pankha', 'पंखा', 'pan-khaa', 'fan', 'm', null, 2],
    ['batti', 'बत्ती', 'bat-tee', 'light', 'f', '💡', 2],
    ['thali', 'थाली', 'thaa-lee', 'plate', 'f', '🍽️', 2],
    ['gilas', 'गिलास', 'gi-laas', 'glass (to drink from)', 'm', null, 2],
    ['cup', 'कप', 'kap', 'cup', 'm', '☕', 2],
    ['chammach', 'चम्मच', 'cham-mach', 'spoon', 'm', '🥄', 2],
    ['chaakoo', 'चाकू', 'chaa-koo', 'knife', 'm', '🔪', 3],
    ['katori', 'कटोरी', 'ka-To-ree', 'small bowl', 'f', '🥣', 2],
    ['baalti', 'बाल्टी', 'baal-Tee', 'bucket', 'f', '🪣', 3],
    ['sabun', 'साबुन', 'saa-bun', 'soap', 'm', '🧼', 2],
    ['jhadoo', 'झाड़ू', 'jhaa-Roo', 'broom', 'f', '🧹', 3],
    ['kainchi', 'कैंची', 'kai~-chee', 'scissors', 'f', '✂️', 3],
    ['phone', 'फ़ोन', 'fon', 'phone', 'm', '📱', 2],
    ['gend', 'गेंद', 'ge~d', 'ball', 'f', '⚽', 1],
    ['khilauna', 'खिलौना', 'khi-lau-naa', 'toy', 'm', '🧸', 2],
    ['gudiya', 'गुड़िया', 'gu-Ri-yaa', 'doll', 'f', '🪆', 2],
    ['gubbara', 'गुब्बारा', 'gub-baa-raa', 'balloon', 'm', '🎈', 2],
    ['patang', 'पतंग', 'pa-tang', 'kite', 'f', '🪁', 2],
    ['chhata', 'छाता', 'chhaa-taa', 'umbrella', 'm', '☂️', 2],
    ['basta', 'बस्ता', 'bas-taa', 'school bag', 'm', '🎒', 3],
    ['takiya', 'तकिया', 'ta-ki-yaa', 'pillow', 'm', null, 3],
    ['kambal', 'कंबल', 'kam-bal', 'blanket', 'm', null, 3],
    ['diya', 'दीया', 'dee-yaa', 'diya (a small oil lamp)', 'm', '🪔', 3],
    ['seedhi', 'सीढ़ी', 'see-Rhee', 'stairs, ladder', 'f', '🪜', 3],
    ['dibba', 'डिब्बा', 'Dib-baa', 'box', 'm', '📦', 2],
    ['tasveer', 'तस्वीर', 'tas-veer', 'picture', 'f', '🖼️', 3],
    ['sheesha', 'शीशा', 'shee-shaa', 'mirror', 'm', '🪞', 3],
    ['tokri', 'टोकरी', "Tok'-ree", 'basket', 'f', '🧺', 3],
    ['ghanti', 'घंटी', 'ghan-Tee', 'bell', 'f', '🔔', 3],
    ['pencil', 'पेंसिल', 'pen-sil', 'pencil', 'f', '✏️', 2],
    ['bistar', 'बिस्तर', 'bis-tar', 'bedding, bed', 'm', null, 3],
    ['kamra', 'कमरा', "kam'-raa", 'room', 'm', null, 3],
    ['dhol', 'ढोल', 'Dhol', 'drum', 'm', '🥁', 3],
  ],
  outside: [
    ['school', 'स्कूल', 'skool', 'school', 'm', '🏫', 2],
    ['dukaan', 'दुकान', 'du-kaan', 'shop', 'f', '🏪', 3],
    ['sadak', 'सड़क', 'sa-Rak', 'road', 'f', '🛣️', 3],
    ['bazaar', 'बाज़ार', 'baa-zaar', 'market', 'm', null, 3],
    ['gaadi', 'गाड़ी', 'gaa-Ree', 'car', 'f', '🚗', 1],
    ['bas', 'बस', 'bas', 'bus', 'f', '🚌', 2],
    ['cycle', 'साइकिल', 'saa-i-kil', 'bicycle', 'f', '🚲', 2],
    ['railgadi', 'रेलगाड़ी', "rel'-gaa-Ree", 'train', 'f', '🚂', 2],
    ['naav', 'नाव', 'naav', 'boat', 'f', '⛵', 3],
    ['hawaijahaz', 'हवाई जहाज़', 'ha-vaa-ee ja-haaz', 'aeroplane', 'm', '✈️', 3],
    ['park', 'पार्क', 'paark', 'park', 'm', '🛝', 2],
    ['mandir', 'मंदिर', 'man-dir', 'temple', 'm', '🛕', 3],
    ['gaanv', 'गाँव', 'gaa~v', 'village', 'm', null, 3],
    ['shehar', 'शहर', 'she-her', 'city, town', 'm', '🏙️', 3],
  ],
  clothes: [
    ['kapde', 'कपड़े', "kap'-Re", 'clothes', 'm', '👚', 2],
    ['kameez', 'कमीज़', 'ka-meez', 'shirt', 'f', '👕', 3],
    ['pant', 'पैंट', 'pai~T', 'trousers', 'f', '👖', 3],
    ['joota', 'जूता', 'joo-taa', 'shoe', 'm', '👟', 2],
    ['moza', 'मोज़ा', 'mo-zaa', 'sock', 'm', '🧦', 3],
    ['topi', 'टोपी', 'To-pee', 'cap, hat', 'f', '🧢', 2],
    ['saadi', 'साड़ी', 'saa-Ree', 'sari', 'f', '🥻', 3],
    ['kurta', 'कुर्ता', 'kur-taa', 'kurta (a long shirt)', 'm', null, 3],
    ['chashma', 'चश्मा', 'chash-maa', 'glasses', 'm', '👓', 3],
    ['dastana', 'दस्ताना', 'das-taa-naa', 'glove', 'm', '🧤', 3],
    ['coat', 'कोट', 'koT', 'coat', 'm', '🧥', 3],
    ['chappal', 'चप्पल', 'chap-pal', 'sandal, slipper', 'f', '🩴', 3],
    ['dupatta', 'दुपट्टा', 'du-paT-Taa', 'dupatta (a long scarf)', 'm', '🧣', 3],
    ['button', 'बटन', 'ba-Tan', 'button', 'm', null, 3],
    ['jeb', 'जेब', 'jeb', 'pocket', 'f', null, 3],
    ['angoothi', 'अँगूठी', 'a~-goo-Thee', 'ring', 'f', '💍', 3],
  ],
  nature: [
    ['sooraj', 'सूरज', 'soo-raj', 'sun', 'm', '☀️', 1],
    ['chaand', 'चाँद', 'chaa~d', 'moon', 'm', '🌙', 1],
    ['tara', 'तारा', 'taa-raa', 'star', 'm', '⭐', 1],
    ['baadal', 'बादल', 'baa-dal', 'cloud', 'm', '☁️', 2],
    ['baarish', 'बारिश', 'baa-rish', 'rain', 'f', '🌧️', 2],
    ['ped', 'पेड़', 'peR', 'tree', 'm', '🌳', 1],
    ['phool', 'फूल', 'phool', 'flower', 'm', '🌸', 1],
    ['patta', 'पत्ता', 'pat-taa', 'leaf', 'm', '🍃', 2],
    ['paudha', 'पौधा', 'pau-dhaa', 'plant', 'm', '🌱', 3],
    ['ghaas', 'घास', 'ghaas', 'grass', 'f', null, 3],
    ['nadi', 'नदी', 'na-dee', 'river', 'f', '🏞️', 3],
    ['pahaad', 'पहाड़', 'pa-haaR', 'mountain', 'm', '⛰️', 3],
    ['samudra', 'समुद्र', 'sa-mu-dra', 'sea', 'm', '🌊', 4],
    ['aag', 'आग', 'aag', 'fire', 'f', '🔥', 2],
    ['hava', 'हवा', 'ha-vaa', 'wind, air', 'f', '💨', 3],
    ['barf', 'बर्फ़', 'barf', 'snow, ice', 'f', '❄️', 3],
    ['indradhanush', 'इंद्रधनुष', 'in-dra-dha-nush', 'rainbow', 'm', '🌈', 4],
    ['patthar', 'पत्थर', 'pat-thar', 'stone', 'm', '🪨', 3],
    ['aasman', 'आसमान', "aas'-maan", 'sky', 'm', null, 3],
    ['mitti', 'मिट्टी', 'miT-Tee', 'soil, mud', 'f', null, 3],
    ['jangal', 'जंगल', 'jan-gal', 'forest', 'm', '🌲', 3],
    ['bijli', 'बिजली', "bij'-lee", 'lightning, electricity', 'f', '⚡', 4],
    ['raat', 'रात', 'raat', 'night', 'f', '🌃', 2],
    ['din', 'दिन', 'din', 'day', 'm', null, 3],
    ['gulab', 'गुलाब', 'gu-laab', 'rose', 'm', '🌹', 3],
    ['kamal', 'कमल', 'ka-mal', 'lotus', 'm', '🪷', 3],
    ['dhoop', 'धूप', 'dhoop', 'sunshine', 'f', null, 3],
    ['duniya', 'दुनिया', 'du-ni-yaa', 'world', 'f', '🌍', 4],
  ],
};

// Plurals that are safe in a frame ("दो केले हैं।"). Written out one by one: nothing is worked out by rule.
const PLURALS: Record<string, [hi: string, say: string]> = {
  kela: ['केले', 'ke-le'],
  santara: ['संतरे', "sant'-re"],
  anda: ['अंडे', 'an-De'],
  aam: ['आम', 'aam'],
  seb: ['सेब', 'seb'],
  roti: ['रोटियाँ', 'ro-Ti-yaa~'],
  laddoo: ['लड्डू', 'laD-Doo'],
  kitaab: ['किताबें', 'ki-taa-be~'],
  kutta: ['कुत्ते', 'kut-te'],
  billi: ['बिल्लियाँ', 'bil-li-yaa~'],
  ghoda: ['घोड़े', 'gho-Re'],
  tota: ['तोते', 'to-te'],
  chooha: ['चूहे', 'choo-he'],
  titli: ['तितलियाँ', "tit'-li-yaa~"],
  machhli: ['मछलियाँ', "machh'-li-yaa~"],
  haathi: ['हाथी', 'haa-thee'],
  bandar: ['बंदर', 'ban-dar'],
  gend: ['गेंदें', 'ge~-de~'],
  gubbara: ['गुब्बारे', 'gub-baa-re'],
  joota: ['जूते', 'joo-te'],
  moza: ['मोज़े', 'mo-ze'],
  tara: ['तारे', 'taa-re'],
  phool: ['फूल', 'phool'],
  patta: ['पत्ते', 'pat-te'],
  chaabi: ['चाबियाँ', 'chaa-bi-yaa~'],
  kursi: ['कुर्सियाँ', 'kur-si-yaa~'],
  gaadi: ['गाड़ियाँ', 'gaa-Ri-yaa~'],
  topi: ['टोपियाँ', 'To-pi-yaa~'],
  ped: ['पेड़', 'peR'],
  khilauna: ['खिलौने', 'khi-lau-ne'],
  bachcha: ['बच्चे', 'bach-che'],
  ladka: ['लड़के', "laR'-ke"],
  ladki: ['लड़कियाँ', "laR'-ki-yaa~"],
  patang: ['पतंगें', 'pa-tan-ge~'],
  aankh: ['आँखें', 'aa~-khe~'],
  dibba: ['डिब्बे', 'Dib-be'],
  pencil: ['पेंसिलें', 'pen-si-le~'],
};

type AdjectiveRow = [id: string, hi: string, say: string, en: string, emoji: string | null, level: HindiLevel, changes: 'changes' | 'same'];

// An adjective that ends in ा changes: ा becomes ी for a feminine noun and े for more than one masculine
// noun. That is a spelling change with no exception among these words except नया (नई, नए), which is written out.
const ADJECTIVES: Record<'colours' | 'describing', AdjectiveRow[]> = {
  colours: [
    ['laal', 'लाल', 'laal', 'red', '🔴', 1, 'same'],
    ['neela', 'नीला', 'nee-laa', 'blue', '🔵', 1, 'changes'],
    ['peela', 'पीला', 'pee-laa', 'yellow', '🟡', 1, 'changes'],
    ['hara', 'हरा', 'ha-raa', 'green', '🟢', 1, 'changes'],
    ['kala', 'काला', 'kaa-laa', 'black', '⚫', 1, 'changes'],
    ['safed', 'सफ़ेद', 'sa-fed', 'white', '⚪', 1, 'same'],
    ['narangi', 'नारंगी', 'naa-ran-gee', 'orange (the colour)', '🟠', 2, 'same'],
    ['gulabi', 'गुलाबी', 'gu-laa-bee', 'pink', '🩷', 2, 'same'],
    ['baingani', 'बैंगनी', "bai~g'-nee", 'purple', '🟣', 3, 'same'],
    ['bhoora', 'भूरा', 'bhoo-raa', 'brown', '🟤', 2, 'changes'],
  ],
  describing: [
    ['bada', 'बड़ा', 'ba-Raa', 'big', null, 1, 'changes'],
    ['chhota', 'छोटा', 'chho-Taa', 'small', null, 1, 'changes'],
    ['achchha', 'अच्छा', 'ach-chhaa', 'good, nice', null, 1, 'changes'],
    ['ganda', 'गंदा', 'gan-daa', 'dirty', null, 2, 'changes'],
    ['saaf', 'साफ़', 'saaf', 'clean', null, 2, 'same'],
    ['garam', 'गरम', 'ga-ram', 'hot, warm', '🥵', 1, 'same'],
    ['thanda', 'ठंडा', 'Than-Daa', 'cold', '🥶', 1, 'changes'],
    ['naya', 'नया', 'na-yaa', 'new', null, 2, 'changes'],
    ['purana', 'पुराना', 'pu-raa-naa', 'old (of a thing)', null, 3, 'changes'],
    ['lamba', 'लंबा', 'lam-baa', 'long, tall', null, 2, 'changes'],
    ['mota', 'मोटा', 'mo-Taa', 'fat, thick', null, 3, 'changes'],
    ['patla', 'पतला', "pat'-laa", 'thin', null, 3, 'changes'],
    ['meetha', 'मीठा', 'mee-Thaa', 'sweet', null, 2, 'changes'],
    ['khatta', 'खट्टा', 'khaT-Taa', 'sour', null, 3, 'changes'],
    ['teekha', 'तीखा', 'tee-khaa', 'spicy', null, 3, 'changes'],
    ['sundar', 'सुंदर', 'sun-dar', 'beautiful', null, 2, 'same'],
    ['khush', 'खुश', 'khush', 'happy', '😀', 1, 'same'],
    ['udaas', 'उदास', 'u-daas', 'sad', '😢', 2, 'same'],
    ['bhaari', 'भारी', 'bhaa-ree', 'heavy', null, 3, 'same'],
    ['halka', 'हल्का', 'hal-kaa', 'light (not heavy)', null, 3, 'changes'],
    ['tez', 'तेज़', 'tez', 'fast', null, 3, 'same'],
    ['ooncha', 'ऊँचा', 'oo~-chaa', 'high, tall', null, 3, 'changes'],
    ['geela', 'गीला', 'gee-laa', 'wet', null, 2, 'changes'],
    ['sookha', 'सूखा', 'soo-khaa', 'dry', null, 3, 'changes'],
    ['thaka', 'थका', 'tha-kaa', 'tired', '🥱', 2, 'changes'],
    ['beemar', 'बीमार', 'bee-maar', 'ill', '🤒', 3, 'same'],
    ['khaali', 'खाली', 'khaa-lee', 'empty', null, 3, 'same'],
    ['bhara', 'भरा', 'bha-raa', 'full', null, 3, 'changes'],
    ['gol', 'गोल', 'gol', 'round', null, 2, 'same'],
    ['seedha', 'सीधा', 'see-dhaa', 'straight', null, 4, 'changes'],
    ['pyaara', 'प्यारा', 'pyaa-raa', 'lovely, dear', null, 2, 'changes'],
    ['bhookha', 'भूखा', 'bhoo-khaa', 'hungry', null, 2, 'changes'],
  ],
};

const ADJECTIVE_FORMS: Record<string, { f: Form; mPl: Form }> = {
  naya: { f: { hi: 'नई', say: 'na-ee' }, mPl: { hi: 'नए', say: 'na-e' } },
};

type VerbRow = [
  id: string,
  en: string,
  emoji: string | null,
  level: HindiLevel,
  stem: string,
  stemSay: string,
  tum: string,
  tumSay: string,
  aap: string,
  aapSay: string,
  habitual: string, // the masculine form; ती and ते take the place of ता
  habitualSay: string,
  infinitive: string,
  infinitiveSay: string,
];

const VERBS: VerbRow[] = [
  ['v-kha', 'eat', '😋', 1, 'खा', 'khaa', 'खाओ', 'khaa-o', 'खाइए', 'khaa-i-e', 'खाता', 'khaa-taa', 'खाना', 'khaa-naa'],
  ['v-pi', 'drink', '🥤', 1, 'पी', 'pee', 'पियो', 'pi-yo', 'पीजिए', 'pee-ji-e', 'पीता', 'pee-taa', 'पीना', 'pee-naa'],
  ['v-so', 'sleep', '😴', 1, 'सो', 'so', 'सोओ', 'so-o', 'सोइए', 'so-i-e', 'सोता', 'so-taa', 'सोना', 'so-naa'],
  ['v-ro', 'cry', '😭', 1, 'रो', 'ro', 'रोओ', 'ro-o', 'रोइए', 'ro-i-e', 'रोता', 'ro-taa', 'रोना', 'ro-naa'],
  ['v-hans', 'laugh', '😄', 1, 'हँस', 'ha~s', 'हँसो', 'ha~-so', 'हँसिए', 'ha~-si-e', 'हँसता', "ha~s'-taa", 'हँसना', "ha~s'-naa"],
  ['v-daud', 'run', '🏃', 1, 'दौड़', 'dauR', 'दौड़ो', 'dau-Ro', 'दौड़िए', 'dau-Ri-e', 'दौड़ता', "dauR'-taa", 'दौड़ना', "dauR'-naa"],
  ['v-chal', 'walk, go along', '🚶', 1, 'चल', 'chal', 'चलो', 'cha-lo', 'चलिए', 'cha-li-e', 'चलता', "chal'-taa", 'चलना', "chal'-naa"],
  ['v-baith', 'sit', null, 1, 'बैठ', 'baiTh', 'बैठो', 'bai-Tho', 'बैठिए', 'bai-Thi-e', 'बैठता', "baiTh'-taa", 'बैठना', "baiTh'-naa"],
  ['v-uth', 'get up', null, 1, 'उठ', 'uTh', 'उठो', 'u-Tho', 'उठिए', 'u-Thi-e', 'उठता', "uTh'-taa", 'उठना', "uTh'-naa"],
  ['v-naach', 'dance', '💃', 1, 'नाच', 'naach', 'नाचो', 'naa-cho', 'नाचिए', 'naa-chi-e', 'नाचता', "naach'-taa", 'नाचना', "naach'-naa"],
  ['v-ga', 'sing', '🎤', 1, 'गा', 'gaa', 'गाओ', 'gaa-o', 'गाइए', 'gaa-i-e', 'गाता', 'gaa-taa', 'गाना', 'gaa-naa'],
  ['v-padh', 'read, study', '📚', 2, 'पढ़', 'paRh', 'पढ़ो', 'pa-Rho', 'पढ़िए', 'pa-Rhi-e', 'पढ़ता', "paRh'-taa", 'पढ़ना', "paRh'-naa"],
  ['v-likh', 'write', '✍️', 2, 'लिख', 'likh', 'लिखो', 'li-kho', 'लिखिए', 'li-khi-e', 'लिखता', "likh'-taa", 'लिखना', "likh'-naa"],
  ['v-dekh', 'look, see', '👀', 1, 'देख', 'dekh', 'देखो', 'de-kho', 'देखिए', 'de-khi-e', 'देखता', "dekh'-taa", 'देखना', "dekh'-naa"],
  ['v-sun', 'listen, hear', '🎧', 1, 'सुन', 'sun', 'सुनो', 'su-no', 'सुनिए', 'su-ni-e', 'सुनता', "sun'-taa", 'सुनना', "sun'-naa"],
  ['v-bol', 'speak, say', '🗣️', 1, 'बोल', 'bol', 'बोलो', 'bo-lo', 'बोलिए', 'bo-li-e', 'बोलता', "bol'-taa", 'बोलना', "bol'-naa"],
  ['v-aa', 'come', null, 1, 'आ', 'aa', 'आओ', 'aa-o', 'आइए', 'aa-i-e', 'आता', 'aa-taa', 'आना', 'aa-naa'],
  ['v-ja', 'go', null, 1, 'जा', 'jaa', 'जाओ', 'jaa-o', 'जाइए', 'jaa-i-e', 'जाता', 'jaa-taa', 'जाना', 'jaa-naa'],
  ['v-de', 'give', null, 1, 'दे', 'de', 'दो', 'do', 'दीजिए', 'dee-ji-e', 'देता', 'de-taa', 'देना', 'de-naa'],
  ['v-le', 'take', null, 1, 'ले', 'le', 'लो', 'lo', 'लीजिए', 'lee-ji-e', 'लेता', 'le-taa', 'लेना', 'le-naa'],
  ['v-khel', 'play', null, 1, 'खेल', 'khel', 'खेलो', 'khe-lo', 'खेलिए', 'khe-li-e', 'खेलता', "khel'-taa", 'खेलना', "khel'-naa"],
  ['v-kood', 'jump', null, 1, 'कूद', 'kood', 'कूदो', 'koo-do', 'कूदिए', 'koo-di-e', 'कूदता', "kood'-taa", 'कूदना', "kood'-naa"],
  ['v-tair', 'swim', '🏊', 2, 'तैर', 'tair', 'तैरो', 'tai-ro', 'तैरिए', 'tai-ri-e', 'तैरता', "tair'-taa", 'तैरना', "tair'-naa"],
  ['v-dho', 'wash', null, 2, 'धो', 'dho', 'धोओ', 'dho-o', 'धोइए', 'dho-i-e', 'धोता', 'dho-taa', 'धोना', 'dho-naa'],
  ['v-khol', 'open', '🔓', 2, 'खोल', 'khol', 'खोलो', 'kho-lo', 'खोलिए', 'kho-li-e', 'खोलता', "khol'-taa", 'खोलना', "khol'-naa"],
  ['v-ruk', 'stop', '🛑', 1, 'रुक', 'ruk', 'रुको', 'ru-ko', 'रुकिए', 'ru-ki-e', 'रुकता', "ruk'-taa", 'रुकना', "ruk'-naa"],
  ['v-soch', 'think', '🤔', 3, 'सोच', 'soch', 'सोचो', 'so-cho', 'सोचिए', 'so-chi-e', 'सोचता', "soch'-taa", 'सोचना', "soch'-naa"],
  ['v-pakad', 'catch, hold', null, 2, 'पकड़', 'pa-kaR', 'पकड़ो', "pak'-Ro", 'पकड़िए', "pak'-Ri-e", 'पकड़ता', "pa-kaR'-taa", 'पकड़ना', "pa-kaR'-naa"],
  ['v-phenk', 'throw', null, 2, 'फेंक', 'phe~k', 'फेंको', 'phe~-ko', 'फेंकिए', 'phe~-ki-e', 'फेंकता', "phe~k'-taa", 'फेंकना', "phe~k'-naa"],
  ['v-bana', 'make', null, 2, 'बना', 'ba-naa', 'बनाओ', 'ba-naa-o', 'बनाइए', 'ba-naa-i-e', 'बनाता', 'ba-naa-taa', 'बनाना', 'ba-naa-naa'],
  ['v-la', 'bring', null, 1, 'ला', 'laa', 'लाओ', 'laa-o', 'लाइए', 'laa-i-e', 'लाता', 'laa-taa', 'लाना', 'laa-naa'],
  ['v-rakh', 'put, keep', null, 2, 'रख', 'rakh', 'रखो', 'ra-kho', 'रखिए', 'ra-khi-e', 'रखता', "rakh'-taa", 'रखना', "rakh'-naa"],
  ['v-chhoo', 'touch', null, 1, 'छू', 'chhoo', 'छुओ', 'chhu-o', 'छुइए', 'chhu-i-e', 'छूता', 'chhoo-taa', 'छूना', 'chhoo-naa'],
  ['v-naha', 'have a bath', '🛁', 2, 'नहा', 'na-haa', 'नहाओ', 'na-haa-o', 'नहाइए', 'na-haa-i-e', 'नहाता', 'na-haa-taa', 'नहाना', 'na-haa-naa'],
  ['v-paka', 'cook', '🍳', 3, 'पका', 'pa-kaa', 'पकाओ', 'pa-kaa-o', 'पकाइए', 'pa-kaa-i-e', 'पकाता', 'pa-kaa-taa', 'पकाना', 'pa-kaa-naa'],
  ['v-gin', 'count', '🔢', 2, 'गिन', 'gin', 'गिनो', 'gi-no', 'गिनिए', 'gi-ni-e', 'गिनता', "gin'-taa", 'गिनना', "gin'-naa"],
  ['v-chadh', 'climb', '🧗', 3, 'चढ़', 'chaRh', 'चढ़ो', 'cha-Rho', 'चढ़िए', 'cha-Rhi-e', 'चढ़ता', "chaRh'-taa", 'चढ़ना', "chaRh'-naa"],
  ['v-kar', 'do', null, 1, 'कर', 'kar', 'करो', 'ka-ro', 'कीजिए', 'kee-ji-e', 'करता', "kar'-taa", 'करना', "kar'-naa"],
];

type OtherRow = [id: string, hi: string, say: string, en: string, level: HindiLevel, irregular?: 'irregular'];

const OTHERS: Record<'everyday' | 'question' | 'numbers', OtherRow[]> = {
  everyday: [
    ['haan', 'हाँ', 'haa~', 'yes', 1],
    ['nahin', 'नहीं', 'na-hee~', 'no, not', 1],
    ['yeh', 'यह', 'yeh', 'this', 1, 'irregular'],
    ['voh', 'वह', 'voh', 'that; he, she', 1, 'irregular'],
    ['main', 'मैं', 'mai~', 'I', 1],
    ['tum', 'तुम', 'tum', 'you (to a child or a friend)', 1],
    ['aap', 'आप', 'aap', 'you (to a grown-up)', 1],
    ['ham', 'हम', 'ham', 'we', 2],
    ['mera', 'मेरा', 'me-raa', 'my', 1],
    ['aur', 'और', 'aur', 'and; more', 1],
    ['yahaan', 'यहाँ', 'ya-haa~', 'here', 1],
    ['vahaan', 'वहाँ', 'va-haa~', 'there', 1],
    ['aaj', 'आज', 'aaj', 'today', 2],
    ['kal', 'कल', 'kal', 'tomorrow; yesterday', 2],
    ['ab', 'अब', 'ab', 'now', 2],
    ['oopar', 'ऊपर', 'oo-par', 'up, above', 1],
    ['neeche', 'नीचे', 'nee-che', 'down, below', 1],
    ['andar', 'अंदर', 'an-dar', 'inside', 2],
    ['baahar', 'बाहर', 'baa-har', 'outside', 2],
    ['paas', 'पास', 'paas', 'near', 2],
    ['door', 'दूर', 'door', 'far', 2],
    ['aage', 'आगे', 'aa-ge', 'in front, ahead', 3],
    ['peechhe', 'पीछे', 'pee-chhe', 'behind', 3],
    ['namaste', 'नमस्ते', 'na-mas-te', 'hello; goodbye', 1],
    ['dhanyavaad', 'धन्यवाद', 'dhan-ya-vaad', 'thank you', 1],
    ['shukriya', 'शुक्रिया', 'shuk-ri-yaa', 'thank you', 2],
    ['theek', 'ठीक', 'Theek', 'fine, all right', 1],
    ['phir', 'फिर', 'phir', 'again; then', 2],
    ['bhi', 'भी', 'bhee', 'also, too', 2],
    ['bahut', 'बहुत', 'ba-hut', 'very, a lot', 1],
    ['thoda', 'थोड़ा', 'tho-Raa', 'a little', 2],
    ['chahiye', 'चाहिए', 'chaa-hi-e', 'want, need (मुझे ... चाहिए)', 2],
    ['pasand', 'पसंद', 'pa-sand', 'liked (मुझे ... पसंद है)', 2],
    ['hai', 'है', 'hai', 'is', 1],
    ['dheere', 'धीरे', 'dhee-re', 'slowly, softly', 2],
    ['jaldi', 'जल्दी', 'jal-dee', 'quickly, soon', 2],
    ['saath', 'साथ', 'saath', 'together, with', 3],
    ['zyada', 'ज़्यादा', 'zyaa-daa', 'more, too much', 3],
    ['kam', 'कम', 'kam', 'less, few', 3],
  ],
  question: [
    ['kya', 'क्या', 'kyaa', 'what', 2],
    ['kaun', 'कौन', 'kaun', 'who', 3],
    ['kahaan', 'कहाँ', 'ka-haa~', 'where', 2],
    ['kab', 'कब', 'kab', 'when', 3],
    ['kyon', 'क्यों', 'kyo~', 'why', 3],
    ['kaise', 'कैसे', 'kai-se', 'how', 3],
    ['kitna', 'कितना', "kit'-naa", 'how much', 3],
    ['kiska', 'किसका', "kis'-kaa", 'whose', 3],
    ['kaunsa', 'कौन सा', 'kaun saa', 'which one', 3],
  ],
  numbers: [
    ['n1', 'एक', 'ek', 'one', 1],
    ['n2', 'दो', 'do', 'two', 1],
    ['n3', 'तीन', 'teen', 'three', 1],
    ['n4', 'चार', 'chaar', 'four', 1],
    ['n5', 'पाँच', 'paa~ch', 'five', 1],
    ['n6', 'छह', 'chheh', 'six', 2, 'irregular'],
    ['n7', 'सात', 'saat', 'seven', 2],
    ['n8', 'आठ', 'aaTh', 'eight', 2],
    ['n9', 'नौ', 'nau', 'nine', 2],
    ['n10', 'दस', 'das', 'ten', 2],
    ['n11', 'ग्यारह', 'gyaa-rah', 'eleven', 5],
    ['n12', 'बारह', 'baa-rah', 'twelve', 5],
    ['n13', 'तेरह', 'te-rah', 'thirteen', 5],
    ['n14', 'चौदह', 'chau-dah', 'fourteen', 5],
    ['n15', 'पंद्रह', 'pan-drah', 'fifteen', 5],
    ['n16', 'सोलह', 'so-lah', 'sixteen', 5],
    ['n17', 'सत्रह', 'sat-rah', 'seventeen', 5],
    ['n18', 'अठारह', 'a-Thaa-rah', 'eighteen', 5],
    ['n19', 'उन्नीस', 'un-nees', 'nineteen', 5],
    ['n20', 'बीस', 'bees', 'twenty', 5],
  ],
};

// Words said differently from their spelling (say.ts): an "a" beside ह.
const IRREGULAR_NOUNS: ReadonlySet<string> = new Set(['behen', 'shahad', 'gilahri', 'shehar']);

function swapEnd(text: string, from: string, to: string): string {
  if (!text.endsWith(from)) throw new Error(`"${text}" does not end in "${from}"`);
  return text.slice(0, text.length - from.length) + to;
}

function nounWords(): HindiWord[] {
  const rows: [Theme, NounRow][] = (Object.keys(NOUNS) as Theme[]).flatMap((theme) => (NOUNS[theme] ?? []).map((row): [Theme, NounRow] => [theme, row]));
  return rows.map(([theme, [id, hi, say, en, gender, emoji, level]]) => {
    const word: HindiWord = { id, hi, say, en, gender, kind: 'noun', theme, emoji, level };
    if (IRREGULAR_NOUNS.has(id)) word.irregular = true;
    const plural = PLURALS[id];
    if (plural) word.plural = { hi: plural[0], say: plural[1] };
    return word;
  });
}

function adjectiveWords(): HindiWord[] {
  return (['colours', 'describing'] as const).flatMap((theme) =>
    ADJECTIVES[theme].map(([id, hi, say, en, emoji, level, changes]) => {
      const word: HindiWord = { id, hi, say, en, gender: null, kind: 'adjective', theme, emoji, level };
      if (changes === 'changes') {
        word.forms = ADJECTIVE_FORMS[id] ?? {
          f: { hi: swapEnd(hi, 'ा', 'ी'), say: swapEnd(say, 'aa', 'ee') },
          mPl: { hi: swapEnd(hi, 'ा', 'े'), say: swapEnd(say, 'aa', 'e') },
        };
      }
      return word;
    }),
  );
}

function verbWords(): HindiWord[] {
  return VERBS.map(([id, en, emoji, level, stem, stemSay, tum, tumSay, aap, aapSay, habitual, habitualSay, infinitive, infinitiveSay]) => ({
    id,
    hi: tum,
    say: tumSay,
    en,
    gender: null,
    kind: 'verb',
    theme: 'actions',
    emoji,
    level,
    verb: {
      stem: { hi: stem, say: stemSay },
      tum: { hi: tum, say: tumSay },
      aap: { hi: aap, say: aapSay },
      habitual: {
        m: { hi: habitual, say: habitualSay },
        f: { hi: swapEnd(habitual, 'ता', 'ती'), say: swapEnd(habitualSay, 'taa', 'tee') },
        mPl: { hi: swapEnd(habitual, 'ता', 'ते'), say: swapEnd(habitualSay, 'taa', 'te') },
      },
      infinitive: { hi: infinitive, say: infinitiveSay },
    },
  }));
}

function otherWords(): HindiWord[] {
  return (['everyday', 'question', 'numbers'] as const).flatMap((theme) =>
    OTHERS[theme].map(([id, hi, say, en, level, irregular]) => {
      const word: HindiWord = { id, hi, say, en, gender: null, kind: 'other', theme, emoji: null, level };
      if (irregular) word.irregular = true;
      return word;
    }),
  );
}

// Every word, grouped by theme in teaching order.
export const HINDI_WORDS: readonly HindiWord[] = [...nounWords(), ...adjectiveWords(), ...verbWords(), ...otherWords()];

const BY_ID: ReadonlyMap<string, HindiWord> = new Map(HINDI_WORDS.map((word) => [word.id, word]));

// The word with this id. Throws on an id that is not in the list, so a typing slip in content is found at once.
export function hindiWord(id: string): HindiWord {
  const word = BY_ID.get(id);
  if (!word) throw new Error(`No Hindi word "${id}"`);
  return word;
}

// The words of a level and every level below it.
export function wordsUpTo(level: HindiLevel): HindiWord[] {
  return HINDI_WORDS.filter((word) => word.level <= level);
}

// Words that can be shown as a picture.
export function picturable(words: readonly HindiWord[]): HindiWord[] {
  return words.filter((word) => word.emoji !== null);
}

// The numbers 1 to 20 in order: a lookup table, because Hindi number words follow no rule.
export const HINDI_NUMBERS: readonly HindiWord[] = HINDI_WORDS.filter((word) => word.theme === 'numbers');
