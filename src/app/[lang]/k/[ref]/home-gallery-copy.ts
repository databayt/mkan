import type { GalleryLabels } from "./home-gallery";

export const GALLERY_COPY: Record<"en" | "ar" | "rw" | "fr", GalleryLabels> = {
  en: {
    tour: "Photo tour", all: "All photos", count: "{n} photos", countOne: "1 photo", of: "Photo {n} of {total}", open: "Show all photos", close: "Close", note: "Photos made from the home's own video and enhanced.",
    rooms: { living: "Living room", dining: "Dining area", kitchen: "Kitchen", bedroom: "Bedroom", bathroom: "Bathroom", hallway: "Hallway", outside: "Outside", view: "View", detail: "Details" },
  },
  ar: {
    tour: "جولة بالصور", all: "كل الصور", count: "عدد الصور: {n}", countOne: "صورة واحدة", of: "الصورة {n} من {total}", open: "عرض كل الصور", close: "إغلاق", note: "صور مأخوذة من فيديو المنزل نفسه ومحسّنة.",
    rooms: { living: "غرفة المعيشة", dining: "منطقة الطعام", kitchen: "المطبخ", bedroom: "غرفة النوم", bathroom: "الحمّام", hallway: "الممر", outside: "الخارج", view: "الإطلالة", detail: "تفاصيل" },
  },
  rw: {
    tour: "Gutembera mu mafoto", all: "Amafoto yose", count: "Amafoto {n}", countOne: "Ifoto 1", of: "Ifoto {n} kuri {total}", open: "Reba amafoto yose", close: "Funga", note: "Amafoto yakuwe muri videwo y'iyi nzu kandi yanogejwe.",
    rooms: { living: "Icyumba cy'uruganiriro", dining: "Aho kurira", kitchen: "Igikoni", bedroom: "Icyumba cyo kuraramo", bathroom: "Ubwiherero", hallway: "Koridoro", outside: "Hanze", view: "Ibyo ureba", detail: "Ibindi" },
  },
  fr: {
    tour: "Visite en photos", all: "Toutes les photos", count: "{n} photos", countOne: "1 photo", of: "Photo {n} sur {total}", open: "Voir toutes les photos", close: "Fermer", note: "Photos tirées de la vidéo du logement et améliorées.",
    rooms: { living: "Salon", dining: "Coin repas", kitchen: "Cuisine", bedroom: "Chambre", bathroom: "Salle de bain", hallway: "Couloir", outside: "Extérieur", view: "Vue", detail: "Détails" },
  },
};
