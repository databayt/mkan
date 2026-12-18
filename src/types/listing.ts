export interface Listing {
  id: number;
  code?: string | null;
  sourceListingId?: string | null;
  title: string | null;
  description: string | null;
  pricePerNight: number | null;
  rentPeriod?: "NIGHTLY" | "MONTHLY" | null;
  priceMonth?: number | null;
  currency?: string | null;
  securityDeposit?: number | null;
  applicationFee?: number | null;
  cleaningFee?: number | null;
  weeklyDiscount?: number | null;
  monthlyDiscount?: number | null;
  photoUrls: string[];
  videoUrl?: string | null
  videoPosterUrl?: string | null
  /** Which room each photo shows, keyed by photo URL (lib/photo-rooms.ts). */
  photoRooms?: unknown;
  coverBlur?: string | null;
  coverBlurUrl?: string | null;
  amenities?: string[];
  highlights?: string[];
  isPetsAllowed?: boolean;
  isParkingIncluded?: boolean;
  bedrooms?: number | null;
  bathrooms?: number | null;
  squareFeet?: number | null;
  guestCount?: number;
  propertyType?: string | null;
  postedDate: Date | null;
  averageRating?: number | null;
  numberOfReviews?: number | null;
  isGuestFavorite?: boolean;
  draft: boolean;
  isPublished: boolean;
  instantBook?: boolean;
  location: {
    id: number;
    address: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    latitude: number;
    longitude: number;
    zoneKey?: string | null;
    neighbourhood?: string | null;
    sector?: string | null;
  } | null;
  host: {
    id: string;
    email: string;
    phoneNumber: string | null;
    username: string | null;
  };
} 