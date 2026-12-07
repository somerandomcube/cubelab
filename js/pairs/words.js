// Starter words for every letter pair: ROWS[first] lists the second letter A…Z in order,
// without the first letter itself (doubles never come up, see isDouble in store.js).
// Each word starts with the first letter (X also counts as "ex") and has the second letter
// later on; no word is used twice. js/pairs/selftest.js checks all of that.

const ROWS = {
  A: 'abs|acorn|adidas shoe|aeroplane|afro|agent|ashtray|airbag|Ajax|AK-47|alien|ambulance|ant|aorta|apple|aquarium|arrow|astronaut|ATM|Audi|avocado|award|axe|Ayers Rock|Aztec',
  B: 'banana|bacon|bed|bee|beef|bug|Bahamas|bison|banjo|bike|balloon|bomb|bunny|boa|bagpipes|BBQ|bear|bus|bat|burger|beaver|bow tie|box|boy|Buzz Lightyear',
  C: 'cactus|cobra|CD|celery|coffee|cigar|cheese|circus|Cajun spice|cake|clown|camel|cannon|cow|cup|croquet|crown|castle|cat|cube|cave|crow|crucifix|cyclops|czar',
  D: 'dam|doorbell|dice|desert|daffodil|dog|dollhouse|diamond|DJ|duck|doll|domino|dinosaur|door|diaper|Dairy Queen|deer|desk|dart|dumbbell|diver|dwarf|Dexter|dynamite|dozen eggs',
  E: 'eagle|eBay|eclair|Ed Sheeran|Eiffel Tower|egg|earphones|Einstein|ejector seat|elk|elephant|Eminem|engine|Eeyore|EpiPen|equator|eraser|escalator|E.T.|euro coin|Everest|Ewok|Excalibur|eye|Ezio',
  F: 'fairy|Facebook|face|food|feather|fog|fish|fire|Fiji|fork|flag|foam|fan|foot|flip-flops|frequency|fridge|fist|fort|fungus|fever|firework|fox|fly|freezer',
  G: 'garlic|goblin|Gucci bag|gold bar|gecko|golf|ghost|giraffe|G.I. Joe|goalkeeper|glue|gummy bear|gnome|goat|grape|GQ magazine|grass|goose|guitar|gun|glove|George Washington|galaxy|gym|gazelle',
  H: 'hair|hobbit|hockey|head|helmet|hoof|hug|hippo|hijacker|hook|hole|hammer|honey|hoop|Harry Potter|headquarters|horse|house|hat|hula skirt|hive|hawk|hexagon|hyena|hazmat suit',
  I: 'Iago|ibuprofen|ice|ID card|Internet Explorer|infant|igloo|inhaler|injection|IKEA|island|iMac|ink|iodine|iPad|IQ test|Iron Man|ice skates|Italy|iguana|ivy|iWatch|ibex|itchy powder|Ibiza',
  J: 'jaguar|James Bond|juice|Jedi|jewel|Jeff Bezos|jug|jackhammer|jigsaw|joker|jelly|jam|jeans|jogger|jeep|Jacques|jar|Jesus|jet|judo|javelin|Jaws|jukebox|jury|Jay-Z',
  K: 'karate|kebab|ketchup|kid|kettle|knife|keg|Khaleesi|king|Kim Jong-un|kilt|kimono|knight|koala|kelp|kumquat|Kermit|kiss|kite|kung fu|Kevin|kiwi|Kleenex|key|kazoo',
  L: 'lasagna|lobster|lock|ladder|leopard|leaf|Lego|lighthouse|lion|LeBron James|lake|lemon|lantern|lollipop|lips|liquorice|lorry|lasso|letter|lungs|lava|lawnmower|lynx|lily|lizard',
  M: 'marble|Mbappe|McDonald\'s|mud|medal|muffin|mug|mohawk|mirror|Michael Jordan|monkey|mole|moon|motorbike|map|mosque|Mario|mouse|mitten|mushroom|movie|Mewtwo|mixer|mayo|maze',
  N: 'nail|Nimbus 2000|nachos|noodle|necklace|Netflix|nugget|nightmare|Nintendo|ninja|Nokia|Nelson Mandela|Nemo|nose|napkin|Nesquik|Nerf gun|NASA|net|nurse|navy ship|newspaper|Nixon|New York|nozzle',
  O: 'oak tree|Obama|octopus|Odin|Oreo|office|ogre|Ohio|oil|orange juice|OK hand|olive|omelette|onion|opera|opaque glass|orca|ostrich|otter|Ouija board|oven|owl|ox|oyster|Ozzy Osbourne',
  P: 'panda|peanut butter|peach|paddle|penguin|pufferfish|pig|phone|pie|pyjamas|Pikachu|pool|puma|pen|potato|plaque|pirate|PlayStation|pot|pumpkin|pavement|paw|pixie|pyramid|pizza',
  Q: 'quack|quarterback|quiche|quad bike|queen|Quaffle|Quagmire|Quahog|quill|Qui-Gon Jinn|Quaker Oats|quail|question mark|quinoa|quokka|Q-tip|QR code|quicksand|quilt|quest|quiver|qwerty|Quixote|quay|quiz',
  R: 'rain|robot|race car|radio|reindeer|roof|rug|rhino|ring|Rio de Janeiro|rake|ruler|ram|Ronaldo|rocket|rope|racquet|rose|rat|rugby|raven|rowboat|Rolex|Ryan Reynolds|razor',
  S: 'sausage|submarine|scissors|soda|seal|sofa|sugar|shark|siren|Samuel L Jackson|skull|slug|smoke|snake|sock|spider|squirrel|syringe|star|sushi|Steve|swan|saxophone|syrup|Suzuki',
  T: 'Tarzan|tuba|taco|toad|teapot|tofu|tiger|thumb|tie|Taj Mahal|tank|tulip|tomato|tuna|toast|toilet paper|tequila|tree|Taylor Swift|turtle|TV|twins|taxi|tyre|tzatziki',
  U: 'Uganda|Uber|unicycle|udder|UEFA trophy|UFO|Ugg boots|U-Haul truck|unagi|Union Jack|ukulele|Ultron|umbrella|unicorn|Uno cards|UPS van|unique snowflake|urn|Usain Bolt|utensils|UV light|underwear|Unix|Uruguay|Uzi',
  V: 'vase|volleyball|vacuum|Vader|Vespa|vampire fangs|vegetables|VHS tape|violin|VW Jetta|Viking|Voldemort|vampire|van|volcano|viper|vanquish|VR headset|vest|vet|vulture|VW Beetle|vixen|vinyl|Venezuela',
  W: 'wand|web|witch|wedding|weasel|waffle|wig|whale|Wii remote|windjammer|wok|Wall-E|worm|wine|wolf|whip|Wicked Queen|world record|wasp|water|Wu-Tang Clan|wave|wax|wyvern|wizard',
  X: 'exam|Xbox|excavator|XD laughing face|xenomorph|X Factor|X-ray goggles|exhaust pipe|exit sign|Xi Jinping|X-ray skeleton|XL T-shirt|Xmas tree|xenon light|XO kisses|explosion|exquisite meal|X-ray|excess baggage|extinguisher|exhumed zombie|Xavier|X-wing|xylophone|Xzibit',
  Y: 'yacht|yearbook|yucca|Yoda|yellow card|yellowfin tuna|yoga|Yahtzee|yin yang|yellow jacket|yak|yolk|yam|yarn|yo-yo|yapping dog|yellow quilt|yard|Yosemite Sam|yeti|Yu-Gi-Oh|Yves Saint Laurent|yawn|yellow xylophone|Yeezys',
  Z: 'Zara|zebra|zucchini|Zoidberg|Zelda|Zac Efron|zigzag|zither|zipper|zoo jeep|Zuckerberg|Zlatan|zombie|zen garden|zoo|zeppelin|zombie queen|Zorro|Zeus|zit|Zulu shield|Zverev|Zimbabwe|ZX Spectrum|Zayn Malik',
};

// a lone last letter (odd number of letters)
const SINGLES = 'ace|bishop|cookie|dolphin|elevator|flute|grenade|hotel|iceberg|jungle|kitchen|laptop|mountain|necktie|ocean|piano|quartz|rainbow|sandwich|trumpet|uniform|village|window|X mark|yellow|zinc';

export const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DEFAULT_WORDS = {};
for (const [a, row] of Object.entries(ROWS)) row.split('|').forEach((w, i) => { DEFAULT_WORDS[a + AZ.replace(a, '')[i]] = w; });
SINGLES.split('|').forEach((w, i) => { DEFAULT_WORDS[AZ[i]] = w; });
export const ROW_LENGTHS = Object.fromEntries(Object.entries(ROWS).map(([a, r]) => [a, r.split('|').length]));
