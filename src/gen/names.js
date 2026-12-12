// Deterministic, pronounceable planet names.  WS.gen.planetName(rng, type) -> string   (type = type object or id)
//
// Styles: words coined from 11 phonetic families (mythic names), roman numerals, Greek-letter star designations, survey
// catalogue codes, evocative compounds ("Saltmere"), possessives ("Orsha's Cradle") and type / faction templates
// ("The Velis Lattice", "Brood-Mother Xil'ath"). Every coined word must pass a pronounceability grammar and a block
// list of well-known franchise and Solar System names.
(function () {
  'use strict';
  const WS = window.WS;
  const W = (s) => s.split(' ');

  // ---------------------------------------------------------------- phonetic families: start + (middle) + ending
  const FAMILIES = {
    // imperial latinate
    aurel: { link: W('l n r t'), mid: W('a e i an en or il'),
      start: W('Aur Val Cor Lux Vel Mar Cael Oct Ser Tib Cass Ign Nov Quin Per Ves Lum Dec Flav Sab Ost Cal Aem Dom Hadr Silv Tull Vitr Ulp Sev Gall Vesp Tarq Aquil Fabr Pallad Merc Valer'),
      end: W('ia ium us ara ona is ax anus ine ora on ena illa antis eon el ivia alis erra urna ensa elia ovan') },
    // classical greek
    hellen: { link: W('n r l th'), mid: W('a e o ra li ne ro'),
      start: W('Al Ar Cal Cass Cer Dae Eri Eu Hal Hel Hes Il Kal Lys Mel Ner Or Pel Phae Sel Ser Thal Thes Xan Ze Anth Iph Andr Chry Dem Epi Gal Kyr Lach Mnem Oly Pyth Rhod Ath Ast Zephyr'),
      end: W('dra ia ion is on os ora une yra essa ene eia ara eon ys ides ope antha eus anthe iope oros ika thos') },
    // northern
    norse: { link: W('r n l v'), mid: W('a i u'),
      start: W('Skad Hrim Vind Isk Nif Jor Ulf Kald Hald Sig Brim Eyr Var Ysg Frosk Hvit Rag Skol Gunn Solv Ivar Vet Bjor Hel Mim Sval Stor Fjal Tor Hrafn Drau Vig Hjal Isa'),
      end: W('heim vik und ir a gard mar dis run holm ar stad eld na ny vang fell nes gil rik mund orn vald') },
    // desert tongues
    sand: { link: W('r h m n'), mid: W('a i u ar'),
      start: W('Az Sah Khe Ra Tam Mez Qa Iss Ham Zah Set Nef Ash Bah Dar Ishm Kar Sab Ur Zem Hath Amar Khar Anu Harr Sekh Sob Meru Nakh Shad Azim Rub Teb Qas Naz'),
      end: W('ir an ud ekh ash iri oun ara et im uk esh ar ani ut is if un amun asa ihar uz') },
    // soft ocean voices
    tide: { link: W('l n r v'), mid: W('a e i o ali ane'),
      start: W('Mar Ael Nai Lor Thal Pel Sel Cor Il Ul Va Ner Am Ond Sir Lu Mel Ya Nim Kai Liv Az Ele Amph Cal Del Mor Nau Pon Ros Syr Ven Wai Ser Mir Thet'),
      end: W('ona essa ira ue aia ene assa ei ora ilo ani ume ia ola ys une antha iri alu elle ina era') },
    // verdant
    grove: { link: W('l n r w'), mid: W('a e i o an'),
      start: W('Ael Bran Cael Elo Fen Gwen Il Lir Mae Nor Syl Verd Tir Aer Isol Rhi Yv Oss Eir Wil Lun Bri Ever Arb Cer Dar Fay Hol Lau Rowan Sor Tam Thorn Ash Alder'),
      end: W('wyn anna ora ith elle is ara eth ienne aine ley ane ys orn a ia vale ien orel mere iel') },
    // basalt and slag
    forge: { link: W('r k z'), mid: W('a o u ar'),
      start: W('Vul Kra Mor Grim Zar Ash Pyr Ign Cin Khar Drak Sul Brog Gor Skar Tor Ur Durn Karn Mag Vor Rhak Grul Brak Dorn Kog Mol Obs Ragn Skul Thrag Uzg Zhor Bal'),
      end: W('ax oth gar ek os ur azh orn ath uk ron agh esk dur ok us ak orth um ar ig orr') },
    // crystalline / uncanny
    prism: { link: W('l n r th'), mid: W('a e i y'),
      start: W('Xy Qui Zer Ny Ix Oph Chry Lum Phae Iri Vey Zeph Eid Sy Thy Qel Axi Lyr Cyr Ess Ith Ael Amar Cel Ere Hya Ilm Neb Opal Quar Tan Vel Xan Ul'),
      end: W('ith ael yx ion ra une ix aris alia ine ope is anth yra eon ora yss elle ium ys') },
    // grand sky giants
    void: { link: W('r n th l'), mid: W('a o u or'),
      start: W('Aur Bor Or Zeph Tyr Vor Hal Osir Bael Am Sar Thun Vast Myr Ob Mal Ulth Cor Gan Zor Oby Hroth Aster Colos Gorg Magn Nim Olym Prim Rhad Stel Ur Zan Ky'),
      end: W('ion ar oth eus us aros ond an or ior azar um ath ex ul antis anth oron ades ymos eth') },
    // alien biology
    xeno: { link: W('r z k'), mid: W('a i u aa'),
      start: W('Xil Ssa Myc Ul Vex Chy Zhi Nhal Ik Qor Yss Kesh Vra Shae Ghyl Ill Zha Nyx Sk Thra Ixi Ghor Kha Oss Qua Rha Vho Xhu Zhu Uth Axh'),
      end: W('ath ix ume ora eph yss ul ai ith aar iq ess orr un ak uun ek azz ysh om') },
    // constructed / machine
    axiom: { link: W('t r n x'), mid: W('a e i o'),
      start: W('Axi Merid Heli Orth Cael Syn Cog Dyn Aeg Tess Quor Nex Prax Kin Opt Sig Tel Vect Cyg Arc Ferr Algo Calc Logi Mach Mod Para Prot Rel Strat Tec Vox Zen'),
      end: W('um on ex ia ar or ium ix eta ine ad ys ant ara onis trix ode ion ent') },
  };
  const APOSTROPHE_A = W('Xil Ssa Myc Vex Nhal Yss Ghyl Ith Zhae Ul Chy Kri Shaa Vra Ix Qua');
  const APOSTROPHE_B = W('ath ix aar eph uun ith orr yss aq ei ul esh ira');

  // ---------------------------------------------------------------- pronounceability grammar
  const DIGRAPHS = new Set(W('th sh ch ph kh zh dh gh rh qu'));
  const ONSETS = new Set(W('br bl cr cl dr fr fl gr gl kr kl pr pl tr vr sc sk sl sm sn sp st sw thr shr hr hv sv kv gw ss nh chr phr khr'));
  const MEDIALS = new Set(W('lb lc ld lf lg lk lm ln lp ls lt lv lz lth lph mb mp mn ms nc nd ng nk ns nt nv nz nth nh nch rb rc rd rf rg rk rl rm rn rp rs rsh rt rth rv rz rch sc sk sl sm sn sp st sth shk ct ks kt ps pt br bl cr cl dr fr fl gr gl kr kl pr pl tr vr thr shr gn dl dn tl tm vl zl ll mm nn rr ss tt xt mf ndr mbr str ngr rdr ldr nst rst ntr mpr'));
  const CODAS = new Set(W('nd nt rn rk rd rm ld lm st sk ng nth rth lt ks rs ls ns mn ss ll rr'));
  const isV = (ch) => 'aeiouy'.includes(ch);

  function tokens(w) {
    const t = [];
    for (let i = 0; i < w.length; i++) {
      const two = w.slice(i, i + 2);
      if (DIGRAPHS.has(two)) { t.push(two); i++; } else t.push(w[i]);
    }
    return t;
  }
  const isVowelToken = (tok, i, t) => tok.length === 1 && isV(tok) && !(tok === 'y' && i === 0 && t[1] && isV(t[1]));

  // rude or silly letter runs that syllable gluing can produce
  const NASTY = /anal|anus|arse|cum|cunt|dick|cock|fag|fuc|fuk|jiz|kkk|nazi|nig|penis|piss|poop|porn|rape|sex|shit|slut|whor|wank|twat|boob|semen|turd|crap|butt|vagi|vulv|dild|retard|tit|homo|dong|pube|moron|lust|loli/;
  // franchise worlds, factions and Solar System bodies that must never come out of the generator
  const BLOCKED = new Set(W(
    'tatooine arrakis coruscant pandora hoth endor dagobah naboo kamino mustafar vulcan kronos reach halo zebes gallifrey '
    + 'trantor caladan giedi solaris krypton cybertron azeroth midgar spira thessia palaven rannoch tuchanka illium noveria '
    + 'virmire feros therum cadia macragge baal fenris nostramo korhal aiur char zerus kharak hiigara mandalore alderaan '
    + 'bespin yavin jakku crait scarif exegol bajor cardassia romulus remus andoria risa betazed arda mordor gondor rohan '
    + 'narnia westeros essos hyrule termina lordran tamriel nirn tyria norrath barsoom gethen anarres urras chiron magrathea '
    + 'betelgeuse skaro mondas minbar narn abydos chulak atlantis caprica kobol catachan krieg vostroya ryza medusa nocturne '
    + 'tanith vraks tallarn mordian valhalla olympia colchis caliban chemos prospero chogoris nuceria cthonia inwit barbarus '
    + 'earth terra mars venus mercury jupiter saturn uranus neptune pluto titan europa io ganymede callisto triton enceladus '
    + 'ceres vesta eris luna sol sedna deimos phobos charon miranda ariel persephone hyperion vega sirius mira altair antares '
    + 'rigel deneb arcturus capella procyon polaris spica sanctuary terminus ilus laconia pern hain corellia ryloth lothal '
    + 'jedha takodana kashyyyk geonosis utapau felucia dantooine korriban sullust manaan taris ossus tython nevarro sorgan '
    + 'peridea kessel dathomir umbara aegis auriga vodyani eden gaia nibiru nessus eorzea draenor argus kalimdor moria '
    + 'valinor numenor gondolin aman solstheim dathom saiyan namek vegeta irk acheron asgard xandar apokolips lusus ix '
    + 'salusa kaitain ecaz richese tleilax rossak poritrin arrakeen volantis elysium amarr jita caldari zul akila jemison '
    + 'volii sera harvest requiem sanghelios onyx typhon cetus fortuna lave diso leesti chiark vavatch resurgam yharnam '
    + 'thra azur lumbridge asura korin kamina zeon mondo sarkon kronia azir '
    // everyday words, elements, drugs and common given names that would read as a joke on a planet
    + 'valium librium lithium helium barium cerium curium thorium iridium osmium radium titanium cesium sodium yttrium '
    + 'terbium erbium thulium holmium gallium indium caesium velium tibia urina urine vulva anthrax malaria saran '
    + 'maria julia lucia sofia sophia olivia amelia cecilia serena elena helena laura paula lydia silvia diana clara '
    + 'marina carla vera nora lara sara linda dora cora rita nina tina gina lena willy willey melani melanie melina '
    + 'siria syria sabah persia india libia libya arabia iran maya mela cara karina carina salon sirloin amex amys '
    + 'sony nokia lexus audi visa ikea volvo nivea tesla calvin sabine aryan aria arya ella ellie anna annie emma amy '
    + 'claudia marcus severus severa athena mercury merci valeria valerie delia mira myra livia lydia julius cassia '
    + 'sirius solaria zelda leia luke vader sauron frodo gandalf mordred arwen elrond legolas thranduil rivendell lothlorien '
    + 'isengard erebor galadriel boromir faramir eowyn eomer theoden isildur anduin shire '
    // dictionary words and famous proper nouns that the grammar can stumble into
    + 'vulgar machine value venue novel gallon galleon marine vitrine melon mellon demon demos python optant relent telium '
    + 'calcium parent option reline vection proton relator corium perine casson cassine sora serine ilia ileus melene tora veta '
    + 'bahut ashet tamis ramet uran anuran noria arrope molar primar obex magnum cassis quinia maris vespine pelon allene '
    + 'calcine algine orris illess malunion logion parode sahara saharan orion vanessa arlene selina rosalia magnus marilla '
    + 'flavia gunnar harris ramesh raman asha lira hola daria andria serina morue '
    // small Solar System bodies
    + 'helene telesto mimas tethys dione rhea iapetus phoebe amalthea thebe metis himalia elara ananke carme sinope leda oberon '
    + 'titania umbriel puck cordelia ophelia cressida juliet portia rosalind belinda naiad despina galatea larissa proteus nereid '
    + 'hydra styx pallas juno psyche haumea makemake orcus obum amum'));

  function pronounceable(word, fam) {
    const w = word.toLowerCase();
    if (w.length < 4 || w.length > 11) return false;
    if (fam === 'xeno' ? /ii|uu|yy|yi|iy|uy|uo|oy/.test(w) : /aa|ii|uu|yy|yi|iy|uy|uo|oy/.test(w)) return false;
    if (/(..)\1/.test(w) || /(...)\1/.test(w) || /[qjvw]$/.test(w)) return false;
    if (NASTY.test(w) || BLOCKED.has(w)) return false;
    const t = tokens(w);
    let vowelGroups = 0, i = 0;
    while (i < t.length) {
      const vow = isVowelToken(t[i], i, t);
      let j = i;
      while (j < t.length && isVowelToken(t[j], j, t) === vow) j++;
      const run = t.slice(i, j);
      if (vow) {
        vowelGroups++;
        if (run.length > 2) return false;
      } else if (run.length > 1) {
        const key = run.join('');
        const set = i === 0 ? ONSETS : j === t.length ? CODAS : MEDIALS;
        if (!set.has(key)) return false;
      }
      i = j;
    }
    return vowelGroups >= 2 && vowelGroups <= 4;
  }

  /** join two fragments so that the seam stays easy to say */
  function glue(rng, a, b, F) {
    const av = isV(a[a.length - 1]), bv = isV(b[0]);
    if (av && bv) {
      const linked = rng.chance(0.4);
      return a.length <= 3 || linked ? a + rng.pick(F.link) + b : a.slice(0, -1) + b;
    }
    if (!av && !bv) {
      const ta = tokens(a.toLowerCase()), tb = tokens(b);
      if (!MEDIALS.has(ta[ta.length - 1] + tb[0])) return a + rng.pick(['a', 'e', 'i', 'o']) + b;
    }
    return a + b;
  }

  /** a single coined word, e.g. "Velora" */
  function coin(rng, famId) {
    const F = FAMILIES[famId] || FAMILIES.hellen;
    for (let tries = 0; tries < 60; tries++) {
      let w = rng.pick(F.start);
      if (rng.chance(0.3)) w = glue(rng, w, rng.pick(F.mid), F);
      w = glue(rng, w, rng.pick(F.end), F);
      if (pronounceable(w, famId)) return w;
    }
    return 'Aurelon';
  }

  /** an apostrophised alien name, e.g. "Xil'ath" */
  const alien = (rng) => `${rng.pick(APOSTROPHE_A)}'${rng.pick(APOSTROPHE_B)}`;

  // ---------------------------------------------------------------- designations
  const ROMAN = [['I', 3], ['II', 9], ['III', 12], ['IV', 11], ['V', 9], ['VI', 6], ['VII', 5], ['VIII', 3], ['IX', 2], ['X', 1], ['XI', 0.5], ['XII', 0.5]];
  const GREEK = W('Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Rho Sigma Tau Upsilon Phi Chi Psi');
  const SURVEY = W('KV TX VQ NSR AXC HLV QS ORM VSC GXR CZ ESV KSV TYV MV SRV DRX PX ZT WSC LHV NKR');

  /** latin-style genitive of a coined word ("Vellar" -> "Vellaris") used for star designations */
  function genitive(rng, fam) {
    for (let tries = 0; tries < 20; tries++) {
      const w = coin(rng, fam);
      const base = w.replace(/(ium|ius|ion|eon|ia|us|um|os|is|on|ys|a|e|o)$/, '');
      if (base.length < 3) continue;
      const g = base + rng.pick(['is', 'ae', 'oris', 'i', 'ani']);
      if (pronounceable(g, fam)) return g;
    }
    return 'Velaris';
  }

  function catalogue(rng) {
    const p = rng.pick(SURVEY), l = rng.pick(W('b b c c c d d e f g')), n = rng.int(101, 9899);
    const style = rng.weighted([[0, 6], [1, 2], [2, 2], [3, 1]]);
    if (style === 0) return `${p}-${n} ${l}`;
    if (style === 1) return `${p} ${n}${l}`;
    if (style === 2) return `${p}-${rng.int(11, 99)}/${rng.int(2, 9)} ${l}`;
    const hhmm = String(rng.int(0, 23)).padStart(2, '0') + String(rng.int(0, 59)).padStart(2, '0');
    return `${p} J${hhmm}${rng.chance(0.5) ? '+' : '-'}${String(rng.int(0, 89)).padStart(2, '0')} ${l}`;
  }

  // ---------------------------------------------------------------- vocabulary themes for compound / descriptive names
  const THEMES = {
    dry: { pre: W('Ember Sun Dune Cinder Salt Dust Amber Ochre Scorch Mirage Sable Copper Bone Sear Brass Rust Gold Saffron Mesa Wind Red Tawny Scarlet'), suf: W('reach waste fall march spire scar crown vast barrow mesa drift anvil cairn gulch flats rim sands hollow'),
      adj: W('Amber Sunken Scoured Ochre Sere Burnished Shifting Parched Wandering Golden Crimson Weathered'), noun: W('Expanse Waste Basin Mesa Mirage Anvil Throne Sands Flats Dunes Hollow Furrow') },
    wet: { pre: W('Azure Pearl Tide Deep Brine Coral Mist Sea Foam Storm Gull Sapphire Blue Gale Kelp Moon Shell Silver Spray'), suf: W('mere haven deep fall shoal wake reef holm rest strand water crest reach cove spire bay current'),
      adj: W('Azure Drowned Tideworn Boundless Sapphire Murmuring Endless Moonlit Drifting Glassy'), noun: W('Deeps Cradle Shoals Mirror Tide Abyss Maelstrom Sound Current Gulf Atoll Swell') },
    cold: { pre: W('Rime Frost Winter Pale Glass Hail Snow White Silver Gale Hoar Sleet Boreal Moon Iron Star Wolf Howl'), suf: W('hold crown vigil fall barrow heart holm spire mere watch peak drift march field gate cairn'),
      adj: W('Pale Silent Rimebound White Wintering Frozen Hollow Starlit Howling Sleeping'), noun: W('Crown Silence Vigil Barrow Throne Hush Expanse Drift Watch Cairn Dusk') },
    fertile: { pre: W('Green Bloom Fern Gold Honey Willow Briar Moss Dawn Meadow Sun Oak Hazel Amber Elder Ivy Laurel Lily Rain'), suf: W('haven vale mead hearth bower glade garden rest hollow wold grove field wood orchard spring'),
      adj: W('Verdant Emerald Gilded Fertile Evergreen Sunlit Blooming Golden Dewy Bountiful'), noun: W('Garden Hearth Vale Bower Haven Cradle Canopy Grove Orchard Meadow Spring') },
    temperate: { pre: W('Amber Elder Wind Gold Raven Ash Stone Lark River High Sun Oak Mist Heron Green Fallow Autumn Barley'), suf: W('field march dale stead moor ford vale wold crest mere fell hollow reach weald brook haven'),
      adj: W('Windward Elder Golden Quiet Highborn Open Autumnal Misty Gentle Fallow'), noun: W('Plains Uplands Marches Hearth Reaches Steading Downs Weald Heights Fields') },
    sterile: { pre: W('Ash Cinder Slag Iron Coal Char Soot Dust Grim Flint Bleak Basalt Cairn Rust Pumice Barren Shard'), suf: W('fall forge grave scar anvil maw waste ridge crag barrow field gulch shard spire hollow vault'),
      adj: W('Ashen Charred Bleak Hollow Scorched Blighted Rusted Silent Shattered Lifeless'), noun: W('Anvil Furnace Grave Scar Crucible Forge Waste Gulch Shard Spire Barrens') },
    fire: { pre: W('Ember Cinder Pyre Magma Brim Forge Flame Slag Sulfur Scoria Obsidian Ruby Char Hearth'), suf: W('forge fall maw heart crucible anvil scar well throne vein pit cauldron spire rift'),
      adj: W('Burning Molten Seething Infernal Sulfurous'), noun: W('Crucible Furnace Forge Pyre Cauldron Hearth') },
    ruin: { pre: W('Doom Ruin Grave Void Wrath Night Dread Woe Hollow Ash Bane Blight Grief Carrion'), suf: W('fall maw gate heart wake spire mark reach rift scar grave reave fell'),
      adj: W('Fallen Sundered Riven Forsaken Silent Dead'), noun: W('Heart Throne Ruin Wake Pyre Maw Dirge') },
    exotic: { pre: W('Prism Glass Umber Quartz Shade Star Gloam Hex Opal Onyx Amber Violet Mirror Rune Whisper Aurum'), suf: W('spire mirror heart veil shard light well lattice hollow prism vault hex glass bloom wake'),
      adj: W('Veiled Obsidian Glass Uncanny Gleaming Refracted Iridescent Hidden Singing Violet'), noun: W('Mirror Paradox Lantern Enigma Lattice Oddity Prism Vault Cipher Spire Sigil') },
    bio: { pre: W('Spore Root Glow Bloom Mycel Lumen Myrrh Vine Mother Hive Moss Sap Pollen Lantern Weald'), suf: W('weave heart chorus wild deep bloom hollow nest maw grove brood mire tangle crown'),
      adj: W('Teeming Luminous Breathing Dreaming Rootbound Whispering'), noun: W('Mother Chorus Weave Bloom Garden Tangle') },
    artificial: { pre: W('Iron Steel Gild Cog Chrome Aether Prime Neon Spire Copper Cipher Zenith Axis Arc Helix'), suf: W('spire forge nexus gate core lattice works crown array foundry hub spindle vault'),
      adj: W('Gilded Iron Silent Radiant Ceaseless Ordered'), noun: W('Spire Nexus Engine Citadel Array Foundry Axis') },
    gas: { pre: W('Storm Tempest Cloud Thunder Gale Sky'), suf: W('crown eye veil mantle fall'),
      adj: W('Great Banded Tempest Golden Crimson Azure Ancient Silent Pale Vermilion Majestic'), noun: W('Eye Sovereign Colossus Monarch Maelstrom Crown Tide Regent Giant Veil') },
  };
  // compounds that belong to well-known fiction (or are just everyday words)
  const TAKEN = new Set(W('winterhold winterfell goldshire riverwood riverrun riverdale whiterun ironforge starfield stargate deepholm '
    + 'cinderfall oakvale snowpeak moonfall skyfall stormwind highgarden moonglade silvermoon ashenvale ravenholm sunhaven '
    + 'eldervale shadespire stormreach coralreef seawater coalfield'));
  const EPITHETS = ['the Vast', 'the Banded', 'the Sovereign', 'the Storm-Crowned', 'the Elder', 'the Magnificent', 'the Tempestuous', 'the Pale', 'the Wanderer'];

  // ---------------------------------------------------------------- category -> phonetics, vocabulary and style mix
  const NATURAL = [['myth', 34], ['roman', 20], ['compound', 17], ['catalogue', 9], ['poss', 7], ['greek', 7], ['suffix', 4], ['the', 3]];
  const STERILE = [['myth', 24], ['roman', 22], ['catalogue', 23], ['compound', 18], ['greek', 8], ['poss', 5]];
  const EXOTIC = [['myth', 36], ['roman', 17], ['catalogue', 15], ['compound', 12], ['greek', 8], ['the', 6], ['of', 6]];
  const GAS = [['myth', 34], ['roman', 26], ['catalogue', 16], ['greek', 15], ['epithet', 9]];
  const DOOM = [['myth', 22], ['roman', 16], ['catalogue', 18], ['compound', 14], ['the', 14], ['of', 16]];
  const BIO = [['myth', 40], ['alien', 15], ['compound', 15], ['roman', 12], ['poss', 10], ['the', 8]];
  const BUILT = [['myth', 30], ['catalogue', 18], ['suffix', 22], ['roman', 15], ['compound', 15]];
  const CATEGORY = {
    'Telluric / Dry': { fam: [['sand', 7], ['hellen', 2], ['forge', 1]], theme: 'dry', styles: NATURAL },
    'Telluric / Wet': { fam: [['tide', 7], ['hellen', 3]], theme: 'wet', styles: NATURAL },
    'Telluric / Fertile': { fam: [['grove', 6], ['aurel', 2], ['tide', 2]], theme: 'fertile', styles: NATURAL },
    'Telluric / Cold': { fam: [['norse', 7], ['prism', 2], ['hellen', 1]], theme: 'cold', styles: NATURAL },
    'Telluric / Temperate': { fam: [['grove', 5], ['aurel', 4], ['hellen', 1]], theme: 'temperate', styles: NATURAL },
    'Telluric / Sterile': { fam: [['forge', 6], ['hellen', 2], ['sand', 2]], theme: 'sterile', styles: STERILE },
    'Uninhabitable': { fam: [['forge', 5], ['void', 3], ['xeno', 2]], theme: 'ruin', styles: DOOM },
    'Telluric / Exotic': { fam: [['prism', 5], ['hellen', 3], ['xeno', 2]], theme: 'exotic', styles: EXOTIC },
    'Telluric / Habitable': { fam: [['aurel', 5], ['hellen', 5]], theme: 'temperate', styles: NATURAL },
    'Special / Biological': { fam: [['xeno', 5], ['grove', 5]], theme: 'bio', styles: BIO },
    'Special / Habitable': { fam: [['aurel', 5], ['grove', 3], ['hellen', 2]], theme: 'fertile', styles: NATURAL },
    'Special / Artificial': { fam: [['axiom', 7], ['aurel', 3]], theme: 'artificial', styles: BUILT },
    'Artificial Megastructure': { fam: [['axiom', 5], ['aurel', 3], ['prism', 2]], theme: 'artificial', styles: BUILT },
    'Gas Giant': { fam: [['void', 7], ['hellen', 3]], theme: 'gas', styles: GAS },
    'Special / Belt': { fam: [['forge', 5], ['sand', 3], ['norse', 2]], theme: 'sterile', styles: STERILE },
    'Special / Faction': { fam: [['prism', 6], ['xeno', 4]], theme: 'exotic', styles: EXOTIC },
  };

  // ---------------------------------------------------------------- per type adjustments and faction templates
  // {M} coined word, {A} alien name, {G} Greek letter, {n} small number, {N} large number, {C} catalogue code
  const T = (p, list) => ({ p, list });
  const OVERRIDE = {
    'gas-giant': { fam: [['void', 7], ['hellen', 3]], theme: 'gas', styles: GAS },
    'ice': { theme: 'cold', fam: [['norse', 6], ['prism', 4]] },
    'frozen': { theme: 'cold', fam: [['norse', 6], ['forge', 4]] },
    'molten': { theme: 'fire' }, 'lava': { theme: 'fire' }, 'sulfuric': { theme: 'fire' },
    'subsurface-ocean': { theme: 'cold', fam: [['tide', 4], ['prism', 3], ['norse', 3]] },
    'geothermal': { theme: 'cold', fam: [['norse', 5], ['grove', 3], ['prism', 2]] },
    'tomb-world': { theme: 'ruin' },
    'relic-world': { theme: 'temperate', fam: [['aurel', 4], ['hellen', 3], ['sand', 3]] },
    'gaia-world': { fam: [['grove', 4], ['aurel', 3], ['hellen', 3]] },
    'tidally-locked': { fam: [['sand', 4], ['norse', 3], ['hellen', 3]] },
  };
  const TEMPLATES = {
    'molten': T(0.25, ['{M} Crucible', 'Furnace of {M}', "{M}'s Forge", 'The {M} Pyre']),
    'tidally-locked': T(0.2, ['{M} Terminus', "{M}'s Twilight", 'The {M} Divide', 'Janus {M}']),
    'gaia-world': T(0.5, ['{M}', "{M}'s Garden", '{M} Eternal', 'The Cradle of {M}', '{M} Serene', 'Elysia {M}']),
    'tomb-world': T(0.75, ["{M}'s Grave", 'Ashes of {M}', 'Sorrow of {M}', 'The Silent {M}', '{M} Lost', 'Old {M}', "{M}'s Last Hearth"]),
    'relic-world': T(0.7, ['Old {M}', 'Archive of {M}', 'The Vaults of {M}', '{M} Antiqua', 'The {M} Reliquary', 'Precursor {M}']),
    'ecumenopolis': T(0.8, ['{M} Prime', 'Civitas {M}', '{M} Metroplex', 'Throneworld {M}', '{M} Capitoline', 'The {M} Spires', 'Metropolis {M}']),
    'machine-world': T(0.8, ['Foundry {M}', '{M} Forge-{n}', 'Node {n}-{G}', 'Axiom {M}', 'Unit {M}-{N}', '{M} Cogworks', 'The {M} Engine']),
    'nanite-world': T(0.75, ['{M} Cascade', 'Replicant {M}', 'Greytide {M}', '{G} Assembler-{n}', 'The {M} Swarm', '{M} Mimic']),
    'cybernetic': T(0.65, ['{M} Synthesis', 'Cortex {M}', '{M}-Interface', 'The {M} Lattice', '{M} Link-{n}']),
    'hive-world': T(0.75, ['{A}', 'Brood-Mother {A}', 'The {A} Spawn', 'Cradle of {A}', 'Maw of {A}', '{A} Prime', 'The {M} Gestalt']),
    'fungal': T(0.35, ['The {A} Bloom', '{M} Sporefields', '{M} Mycelium', "{A}'s Garden"]),
    'bioluminescent': T(0.3, ['{M} Lumina', 'The {M} Glow', '{M} Nightbloom']),
    'ring-world': T(0.9, ['The {M} Ring', '{M} Annulus', 'Coronet of {M}', '{M} Orbital', 'The Aureate Band of {M}', '{M} Circlet', 'Arc of {M}']),
    'orbital-habitat': T(0.9, ['{M} Station', 'Habitat {M}', '{M} Spindle', 'Port {M}', 'Cradle {M}', '{G}-{n} Torus', '{M} Anchorage', 'New {M} Station']),
    'noetic-loom': T(0.9, ['The {M} Loom', 'Loom of {M}', '{M} Cogitorium', '{M} Mindspindle', 'The Cogitant {M}', '{M} Synapse']),
    'dyson-swarm': T(0.9, ['The {M} Lattice', '{M} Collector Swarm', '{M} Corona Array', 'The Swarm of {M}', '{G} {M} Mirrors', 'Helion {M}']),
    'asteroids': T(0.85, ['{M} Belt', 'The {M} Drift', '{M} Shoals', 'The Shardfields of {M}', '{M} Debris Belt', 'The {M} Ring Field']),
    'crescent': T(0.9, ['Sanctum {M}', '{M} Penumbra', 'The Veiled Cradle of {M}', 'Umbral {M}', '{M} Hollow', 'The Hidden {M}']),
    'broken': T(0.7, ['The Riven {M}', '{M} Sundered', 'Fracture of {M}', "{M}'s Wound", '{M} Rift', 'The Cloven {M}']),
    'shattered': T(0.75, ['Remnant of {M}', 'The Shards of {M}', '{M} Debris Field', "{M}'s Echo", 'Wake of {M}', 'The Unmade {M}']),
    'shrouded': T(0.8, ['The {M} Veil', 'Shroud of {M}', '{M} the Unseen', 'The Whispering {M}', '{M} Maw', 'Veil of {A}']),
    'hot-jupiter': T(0.15, ['Pyre of {M}', '{M} Furnace', 'The {M} Ember']),
  };

  function fill(rng, tpl, fam) {
    return tpl.replace(/\{(\w)\}/g, (m, k) => {
      if (k === 'M') return coin(rng, fam);
      if (k === 'A') return alien(rng);
      if (k === 'G') return rng.pick(GREEK);
      if (k === 'n') return String(rng.int(2, 64));
      if (k === 'N') return String(rng.int(101, 999));
      if (k === 'C') return catalogue(rng);
      return m;
    }).replace(/s's\b/g, "s'");
  }

  function compose(rng, cfg, theme) {
    const fam = rng.weighted(cfg.fam);
    const style = rng.weighted(cfg.styles);
    switch (style) {
      case 'roman': return `${coin(rng, fam)} ${rng.weighted(ROMAN)}`;
      case 'greek': return `${rng.pick(GREEK)} ${genitive(rng, fam)} ${rng.weighted(ROMAN)}`;
      case 'catalogue': return catalogue(rng);
      case 'compound': {
        const a = rng.pick(theme.pre);
        let b = rng.pick(theme.suf);
        while (a.toLowerCase() === b || TAKEN.has((a + b).toLowerCase())) b = theme.suf[(theme.suf.indexOf(b) + 1) % theme.suf.length];
        // fused ("Saltmere") unless the seam reads badly, then two words ("Flint Anvil")
        const spaced = isV(b[0]) || a[a.length - 1].toLowerCase() === b[0] || a.length >= 6 || a.length + b.length > 11 || /(?:th|sh|ch)h/.test((a + b).toLowerCase());
        return spaced ? `${a} ${b[0].toUpperCase()}${b.slice(1)}` : a + b;
      }
      case 'poss': { const m = coin(rng, fam); return `${m}${m.endsWith('s') ? "'" : "'s"} ${rng.pick(theme.noun)}`; }
      case 'of': return `${rng.pick(theme.noun)} of ${coin(rng, fam)}`;
      case 'the': {
        const adj = rng.pick(theme.adj);
        const nouns = theme.noun.filter((n) => n.slice(0, 4).toLowerCase() !== adj.slice(0, 4).toLowerCase()); // no "Silent Silence"
        return `The ${adj} ${rng.pick(nouns)}`;
      }
      case 'epithet': return `${coin(rng, fam)} ${rng.pick(EPITHETS)}`;
      case 'alien': return alien(rng);
      case 'suffix': return `${coin(rng, fam)} ${rng.pick(['Prime', 'Minor', 'Majoris', 'Secundus', 'Tertius', 'Ultima', 'Primus'])}`;
      default: return coin(rng, fam);
    }
  }

  function planetName(rng, type) {
    const t = (typeof type === 'string' ? WS.gen.type?.(type) : type) || {};
    const id = t.id || t.typeId || (typeof type === 'string' ? type : '');
    const base = CATEGORY[t.category] || CATEGORY['Telluric / Temperate'];
    const cfg = { ...base, ...(OVERRIDE[id] || OVERRIDE[t.base] || {}) };
    const theme = THEMES[cfg.theme] || THEMES.temperate;
    const special = TEMPLATES[id];
    let name = '';
    for (let tries = 0; tries < 8; tries++) {
      name = special && rng.chance(special.p) ? fill(rng, rng.pick(special.list), rng.weighted(cfg.fam)) : compose(rng, cfg, theme);
      if (name.length <= 30) break;
    }
    return name;
  }

  WS.gen.planetName = planetName;
  /** building blocks, exposed for tools and tests */
  WS.gen.names = { coin, alien, catalogue, pronounceable, families: Object.keys(FAMILIES) };
})();
