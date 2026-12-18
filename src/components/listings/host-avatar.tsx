import { BlurImage } from "@/components/atom/blur-image"

/** The host's photo, or their initial in a circle. Never a stock picture standing in for a person. */
export default function HostAvatar({ name, image, size }: { name: string; image?: string | null; size: number }) {
  if (image) {
    return (
      <BlurImage src={image} alt={name} width={size} height={size} plain className="size-full object-cover" />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-full items-center justify-center bg-[#222222] font-medium text-white"
      style={{ fontSize: size * 0.42 }}
    >
      {Array.from(name.trim())[0]?.toUpperCase() ?? ""}
    </span>
  )
}
