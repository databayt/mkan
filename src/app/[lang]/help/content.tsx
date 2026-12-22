"use client";

import "@/components/help/help.css";

import { useState } from "react";

import HelpHeader from "@/components/help/header";
import HelpHeading from "@/components/help/heading";
import Tabs, { type HelpTab } from "@/components/help/tabs";
import Band from "@/components/help/band";
import Guides from "@/components/help/guides";
import Article from "@/components/help/article";
import ExploreMore from "@/components/help/explore-more";
import Footer from "@/components/site/footer";

export default function HelpContent() {
  const [activeTab, setActiveTab] = useState<HelpTab>("guest");
  const [query, setQuery] = useState("");

  return (
    <div className="help">
      <HelpHeader />
      <main id="main-content" className="help-wrap">
        <HelpHeading query={query} onQueryChange={setQuery} />
        <Tabs activeTab={activeTab} onTabChange={setActiveTab} />
        <Band tab={activeTab} />
        <Guides tab={activeTab} />
        <Article tab={activeTab} query={query} />
        <ExploreMore />
      </main>
      <Footer />
    </div>
  );
}
