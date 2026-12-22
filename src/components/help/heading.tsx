"use client";

import { Search } from "lucide-react";
import { useSession } from "next-auth/react";

import { useDictionary } from "@/components/internationalization/dictionary-context";

interface HeadingProps {
  query: string;
  onQueryChange: (query: string) => void;
}

export default function HelpHeading({ query, onQueryChange }: HeadingProps) {
  const dict = useDictionary();
  const t = dict?.help?.heading;
  const { data: session, status } = useSession();
  // Logged out is the first paint: the page is static, the name only arrives with the client session.
  const name = status === "authenticated" ? session?.user?.name?.trim().split(/\s+/)[0] : undefined;
  const placeholder = dict.search?.searchHowTos ?? "Search how-tos and more";

  return (
    <div>
      <h1 className="help-title">
        {name
          ? (t?.greetingName ?? "Hi {name}, how can we help?").replace("{name}", name)
          : t?.greeting ?? "Hi, how can we help?"}
      </h1>
      <form
        role="search"
        className="help-search"
        onSubmit={(e) => {
          e.preventDefault();
          document.getElementById("help-articles")?.scrollIntoView({ behavior: "smooth" });
        }}
      >
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label={placeholder}
          placeholder={placeholder}
        />
        <button type="submit" aria-label={t?.search ?? "Search"}>
          <Search size={16} strokeWidth={3} />
        </button>
      </form>
    </div>
  );
}
