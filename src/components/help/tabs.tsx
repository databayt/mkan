"use client";

import { useDictionary } from "@/components/internationalization/dictionary-context";

export type HelpTab = "guest" | "host";

interface TabsProps {
  activeTab: HelpTab;
  onTabChange: (tab: HelpTab) => void;
}

// Only the two roles Mkan has help for: experiences and services have nothing to host yet.
export default function Tabs({ activeTab, onTabChange }: TabsProps) {
  const dict = useDictionary();
  const t = dict?.help?.tabs;

  const tabs: { id: HelpTab; name: string }[] = [
    { id: "guest", name: t?.guest ?? "Guest" },
    { id: "host", name: t?.homeHost ?? "Home host" },
  ];

  return (
    <div role="tablist" className="help-tabs">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          onClick={() => onTabChange(tab.id)}
        >
          {tab.name}
        </button>
      ))}
    </div>
  );
}
