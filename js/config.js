// ============================================================================================
//  Contenu du portfolio — tout le texte modifiable est ici.
//  Pour ajouter une oeuvre plus tard : remplacer un emplacement "slot4" / "slot5" (voir README).
// ============================================================================================

export const ARTIST = {
  firstName: 'Marin',
  lastName: 'Lachenaud',
  season: '2026 — 2027',
  disciplines: 'Peinture · Dessin · Fusain',
  // Laisser vide pour masquer le lien.
  email: '',
  instagram: '',
};

// Textes des oeuvres (cartels + panneaux). Les "id" correspondent aux emplacements du musee.
export const WORKS = {
  guetteur: {
    number: '01',
    title: 'Le Guetteur',
    technique: 'Acrylique sur toile',
    year: '',
    text: "Un chat noir surgit derrière un poteau rongé de rouille et lève les yeux vers quelque chose qu'on ne voit pas. Le corps se défait en coulures : il ne reste que le regard.",
    hint: 'Approchez. Il vous suit des yeux.',
    image: 'assets/art/guetteur.jpg',
  },
  tendresse: {
    number: '02',
    title: 'Tendresse',
    technique: 'Graphite sur papier',
    year: '',
    text: "Deux chiens endormis l'un contre l'autre. Le trait court, nerveux sur les bords, et devient patient là où les têtes se touchent.",
    hint: 'Le dessin se trace à mesure que vous descendez.',
    image: 'assets/art/tendresse.jpg',
  },
  etude: {
    number: '03',
    title: 'Étude de dos',
    technique: 'Fusain numérique',
    year: '',
    text: "Une figure de dos, le bras levé, construite par masses d'ombre plutôt que par contours. Le fusain fait venir la lumière en creusant le noir.",
    hint: 'La poussière de fusain se rassemble.',
    image: 'assets/art/etude.jpg',
  },
  slot4: {
    number: '04',
    title: 'Œuvre à venir',
    technique: 'Emplacement réservé',
    year: '',
    text: 'Ce mur attend sa prochaine pièce.',
    hint: '',
    image: null,
  },
  slot5: {
    number: '05',
    title: 'Œuvre à venir',
    technique: 'Emplacement réservé',
    year: '',
    text: 'La collection 2026 — 2027 continue de s’écrire.',
    hint: '',
    image: null,
  },
};

// --------------------------------------------------------------------------------------------
//  Parcours : arrets de la camera (coordonnees Blender : x, y vers l'avant, z hauteur).
//  hold = temps passe a l'arret, leg = trajet vers l'arret suivant (unites : hauteurs d'ecran).
// --------------------------------------------------------------------------------------------
export const STOPS = [
  { id: 'entree', label: 'Entrée', pos: [0, 0.45, 1.55], look: [0, 6.1, 2.25], fov: 46, hold: 0.7, leg: 1.8,
    via: [ { pos: [3.1, 2.9, 1.66], look: [2.0, 9.0, 2.2] }, { pos: [5.25, 6.6, 1.7], look: [3.0, 12.5, 2.0] }, { pos: [3.2, 10.4, 1.7], look: [0.4, 20, 2.1] } ],
    grade: { tint: [1.04, 1.0, 0.95], sat: 1.0, contrast: 1.06, vignette: 0.62, exposure: 1.0 } },
  { id: 'galerie', label: 'La galerie', pos: [0, 13.6, 1.7], look: [0, 32, 2.35], fov: 46, hold: 0.6, leg: 1.1,
    via: [ { pos: [-0.9, 17.0, 1.7], look: [-5.2, 19.2, 1.85] } ],
    grade: { tint: [1.0, 0.99, 0.97], sat: 1.0, contrast: 1.12, vignette: 0.55, exposure: 0.9 } },
  { id: 'guetteur', label: 'Le Guetteur', pos: [-3.25, 20, 1.7], look: [-6.4, 20, 1.74], fov: 42, hold: 1.5, leg: 1.1,
    via: [ { pos: [0.2, 24.6, 1.7], look: [0.6, 34, 2.0] } ],
    grade: { tint: [0.9, 1.03, 1.06], sat: 1.12, contrast: 1.1, vignette: 0.78, exposure: 0.96 } },
  { id: 'tendresse', label: 'Tendresse', pos: [3.35, 29, 1.7], look: [6.4, 29, 1.74], fov: 42, hold: 1.5, leg: 1.1,
    via: [ { pos: [-0.2, 33.6, 1.7], look: [-0.6, 43, 2.0] } ],
    grade: { tint: [1.07, 1.0, 0.88], sat: 0.82, contrast: 1.04, vignette: 0.66, exposure: 1.02 } },
  { id: 'etude', label: 'Étude de dos', pos: [-3.3, 38, 1.7], look: [-6.4, 38, 1.74], fov: 42, hold: 1.6, leg: 1.0,
    via: [ { pos: [0.2, 42.6, 1.7], look: [0.6, 52, 2.0] } ],
    grade: { tint: [1.0, 1.0, 1.02], sat: 0.1, contrast: 1.22, vignette: 0.85, exposure: 0.98 } },
  { id: 'slot4', label: 'À venir', pos: [3.7, 47, 1.7], look: [6.4, 47, 1.78], fov: 44, hold: 0.7, leg: 0.9,
    via: [ { pos: [-0.2, 51.6, 1.7], look: [-0.6, 61, 2.0] } ],
    grade: { tint: [1.0, 1.0, 1.0], sat: 0.95, contrast: 1.02, vignette: 0.5, exposure: 1.0 } },
  { id: 'slot5', label: 'À venir', pos: [-3.7, 56, 1.7], look: [-6.4, 56, 1.78], fov: 44, hold: 0.7, leg: 1.4,
    via: [ { pos: [-0.6, 60.2, 1.7], look: [0, 70, 2.1] }, { pos: [-1.6, 63.9, 1.7], look: [0, 74, 1.6] } ],
    grade: { tint: [1.0, 1.0, 1.0], sat: 0.95, contrast: 1.02, vignette: 0.5, exposure: 1.0 } },
  { id: 'apropos', label: 'À propos', pos: [-3.4, 65.7, 1.72], look: [0.8, 74.2, 1.25], fov: 48, hold: 1.0, leg: 1.0,
    via: [ { pos: [-1.8, 65.9, 1.74], look: [0.4, 76, 1.6] } ],
    grade: { tint: [1.0, 0.99, 0.98], sat: 1.0, contrast: 1.08, vignette: 0.45, exposure: 0.8 } },
  { id: 'fin', label: 'Contact', pos: [0.4, 66.0, 1.78], look: [0.4, 76, 1.75], fov: 46, hold: 1.2, leg: 0,
    via: [],
    grade: { tint: [1.0, 0.99, 0.98], sat: 1.0, contrast: 1.08, vignette: 0.45, exposure: 0.78 } },
];
