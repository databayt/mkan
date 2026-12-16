// Shared date-picker strings. Lives outside big-search-date-picker.tsx so
// big-search.tsx can read them for its segment labels without a static
// import edge into the picker module — the picker (react-day-picker +
// date-fns locales) is dynamic-imported and must stay out of the initial
// header bundle on /listings, /listings/[id] and /search.
export const pickerTranslations = {
  en: {
    dates: "Dates",
    flexible: "Flexible",
    exactDates: "Exact dates",
    plusMinus1Day: "± 1 day",
    plusMinus2Days: "± 2 days",
    plusMinus3Days: "± 3 days",
    plusMinus7Days: "± 7 days",
    plusMinus14Days: "± 14 days",
    howLongStay: "How long would you like to stay?",
    weekend: "Weekend",
    week: "Week",
    month: "Month",
    goAnytime: "Go anytime",
    goIn: "Go in",
    whenGo: "When do you want to go?",
    monthsName: {
      "0": "January", "1": "February", "2": "March", "3": "April", "4": "May", "5": "June",
      "6": "July", "7": "August", "8": "September", "9": "October", "10": "November", "11": "December"
    }
  },
  ar: {
    dates: "التواريخ",
    flexible: "مرن",
    exactDates: "التواريخ المحددة",
    plusMinus1Day: "± يوم واحد",
    plusMinus2Days: "± يومين",
    plusMinus3Days: "± 3 أيام",
    plusMinus7Days: "± 7 أيام",
    plusMinus14Days: "± 14 يوماً",
    howLongStay: "ما هي مدة إقامتك؟",
    weekend: "عطلة نهاية الأسبوع",
    week: "أسبوع",
    month: "شهر",
    goAnytime: "اذهب في أي وقت",
    goIn: "اذهب في",
    whenGo: "متى تريد الذهاب؟",
    monthsName: {
      "0": "يناير", "1": "فبراير", "2": "مارس", "3": "أبريل", "4": "مايو", "5": "يونيو",
      "6": "يوليو", "7": "أغسطس", "8": "سبتمبر", "9": "أكتوبر", "10": "نوفمبر", "11": "ديسمبر"
    }
  },
  fr: {
    dates: "Dates",
    flexible: "Flexible",
    exactDates: "Dates exactes",
    plusMinus1Day: "± 1 jour",
    plusMinus2Days: "± 2 jours",
    plusMinus3Days: "± 3 jours",
    plusMinus7Days: "± 7 jours",
    plusMinus14Days: "± 14 jours",
    howLongStay: "Combien de temps souhaitez-vous rester ?",
    weekend: "Week-end",
    week: "Semaine",
    month: "Mois",
    goAnytime: "Partir à tout moment",
    goIn: "Partir en",
    whenGo: "Quand voulez-vous partir ?",
    monthsName: {
      "0": "janvier", "1": "février", "2": "mars", "3": "avril", "4": "mai", "5": "juin",
      "6": "juillet", "7": "août", "8": "septembre", "9": "octobre", "10": "novembre", "11": "décembre"
    }
  },
  rw: {
    dates: "Amatariki",
    flexible: "Bihinduka",
    exactDates: "Amatariki nyayo",
    plusMinus1Day: "± umunsi 1",
    plusMinus2Days: "± iminsi 2",
    plusMinus3Days: "± iminsi 3",
    plusMinus7Days: "± iminsi 7",
    plusMinus14Days: "± iminsi 14",
    howLongStay: "Uzamara igihe kingana iki?",
    weekend: "Impera y'icyumweru",
    week: "Icyumweru",
    month: "Ukwezi",
    goAnytime: "Igihe icyo ari cyo cyose",
    goIn: "Mu kwezi kwa",
    whenGo: "Urashaka kugenda ryari?",
    monthsName: {
      "0": "Mutarama", "1": "Gashyantare", "2": "Werurwe", "3": "Mata", "4": "Gicurasi", "5": "Kamena",
      "6": "Nyakanga", "7": "Kanama", "8": "Nzeri", "9": "Ukwakira", "10": "Ugushyingo", "11": "Ukuboza"
    }
  }
} as const;

export const pickerText = (locale: string) =>
  pickerTranslations[locale as keyof typeof pickerTranslations] ?? pickerTranslations.en;
