/**
 * French and Kinyarwanda names for the filter sheet's own lists, keyed by the English label those lists
 * carry. A label missing here shows in English.
 */
const LABELS: Record<string, { fr: string; rw: string }> = {
  Apartment: { fr: "Appartement", rw: "Apartema" },
  Villa: { fr: "Villa", rw: "Vila" },
  Townhouse: { fr: "Maison de ville", rw: "Inzu yo mu mujyi" },
  Cottage: { fr: "Cottage", rw: "Inzu y'icyaro" },
  "Tiny house": { fr: "Mini-maison", rw: "Inzu ntoya" },
  Room: { fr: "Chambre", rw: "Icyumba" },
  "Air conditioning": { fr: "Climatisation", rw: "Icyuma gikonjesha" },
  Wifi: { fr: "Wi-Fi", rw: "WiFi" },
  "Free parking": { fr: "Parking gratuit", rw: "Parikingi y'ubuntu" },
  Pool: { fr: "Piscine", rw: "Pisine" },
  Washer: { fr: "Lave-linge", rw: "Imashini imesa" },
  Dishwasher: { fr: "Lave-vaisselle", rw: "Imashini yoza ibyombo" },
  Refrigerator: { fr: "Réfrigérateur", rw: "Firigo" },
  Microwave: { fr: "Micro-ondes", rw: "Mikorowave" },
  Gym: { fr: "Salle de sport", rw: "Siporo" },
  "High-speed internet": { fr: "Internet haut débit", rw: "Internet yihuta cyane" },
  "Hardwood floors": { fr: "Parquet", rw: "Amagorofa y'ibiti bikomeye" },
  "Walk-in closet": { fr: "Dressing", rw: "Icyumba cy'imyenda" },
  "Pets allowed": { fr: "Animaux acceptés", rw: "Amatungo yemewe" },
  Kitchen: { fr: "Cuisine", rw: "Igikoni" },
  TV: { fr: "Télévision", rw: "Televiziyo" },
  "Dedicated workspace": { fr: "Espace de travail dédié", rw: "Aho gukorera hihariye" },
  "Hair dryer": { fr: "Sèche-cheveux", rw: "Icyuma cyumisha umusatsi" },
  Dryer: { fr: "Sèche-linge", rw: "Imashini yumutsa" },
  Heating: { fr: "Chauffage", rw: "Gushyushya" },
  Iron: { fr: "Fer à repasser", rw: "Ipasi" },
  "Guest favorite": { fr: "Coup de cœur des voyageurs", rw: "Ikunzwe n'abashyitsi" },
  Luxe: { fr: "Luxe", rw: "Luxe" },
  "The most loved homes on Mkan": { fr: "Les logements préférés sur Mkan", rw: "Inzu zikunzwe cyane kuri Mkan" },
  "Luxury homes with elevated design": { fr: "Logements de luxe au design soigné", rw: "Inzu z'akataraboneka zubatse neza" },
  "Step-free guest entrance": { fr: "Entrée de plain-pied", rw: "Irembo ridafite intambwe" },
  "Guest entrance wider than 32 inches": { fr: "Entrée de plus de 81 cm de large", rw: "Irembo rirengeje cm 81 z'ubugari" },
  "Step-free path to the guest entrance": { fr: "Accès de plain-pied jusqu'à l'entrée", rw: "Inzira idafite intambwe igera ku irembo" },
  "Accessible parking spot": { fr: "Place de parking accessible", rw: "Parikingi y'abafite ubumuga" },
  English: { fr: "Anglais", rw: "Icyongereza" },
  Arabic: { fr: "Arabe", rw: "Icyarabu" },
  French: { fr: "Français", rw: "Igifaransa" },
  Spanish: { fr: "Espagnol", rw: "Icyesipanyoli" },
  German: { fr: "Allemand", rw: "Ikidage" },
  Chinese: { fr: "Chinois", rw: "Igishinwa" },
};

export function filterLabel(item: { en: string; ar: string }, locale: string): string {
  if (locale === "ar") return item.ar;
  if (locale === "fr" || locale === "rw") return LABELS[item.en]?.[locale] ?? item.en;
  return item.en;
}
