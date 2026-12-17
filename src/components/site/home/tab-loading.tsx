import ListingsHeader from "@/components/listings/listings-header";
import MobileListingsHeader from "@/components/listings/mobile-listings-header";
import { Skeleton } from "@/components/ui/skeleton";

/** Loading screen of every tab page: the real header stays, so the tab motion runs on while homes load. */
export default function TabLoading() {
  return (
    <div className="min-h-screen bg-white">
      <div className="sticky top-0 z-50 hidden md:block">
        <ListingsHeader />
      </div>
      <MobileListingsHeader variant="home" />
      <div className="home-gutter home-rows" aria-hidden>
        {[0, 1].map((row) => (
          <div key={row} className="mb-10">
            <Skeleton className="mb-4 h-6 w-56" />
            <div className="flex gap-3 overflow-hidden">
              {Array.from({ length: 7 }, (_, i) => (
                <Skeleton key={i} className="home-card-photo aspect-square w-[182px] shrink-0 rounded-[20px]" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
