import { Skeleton } from "@/components/ui/skeleton";

// The frame (header, card, mark) is in the layout — ghost just what is inside the card.
export default function AuthLoading() {
  return (
    <div>
      <Skeleton className="mx-auto h-8 w-48" />
      <div className="auth-form">
        <Skeleton className="w-full rounded-xl" style={{ height: 120 }} />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    </div>
  );
}
