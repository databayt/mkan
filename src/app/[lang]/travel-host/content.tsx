'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useLocale } from '@/components/internationalization/use-locale';
import { Bus, Plus, Building2, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuthRedirect } from '@/hooks/use-auth-redirect';
import { TransportHubSkeleton } from '@/components/atom/skeletons';
import { getMyTransportOffices } from '@/lib/actions/travel-actions';
import { useDictionary } from '@/components/internationalization/dictionary-context';

type TransportOffice = Awaited<ReturnType<typeof getMyTransportOffices>>[number];

export default function TransportHostContent() {
  const router = useRouter();
  const { locale: currentLocale } = useLocale();
  const { session, status } = useAuthRedirect();
  const dict = useDictionary();
  const t = dict.travel.host;
  const tHub = dict?.transportHost?.hub;
  const [offices, setOffices] = useState<TransportOffice[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadOffices() {
      try {
        const myOffices = await getMyTransportOffices();
        setOffices(myOffices);
      } catch (error) {
        console.error('Error loading offices:', error);
      } finally {
        setIsLoading(false);
      }
    }
    if (session) {
      loadOffices();
    }
  }, [session]);

  const handleOfficeClick = (id: number) => {
    router.push(`/${currentLocale}/travel-host/${id}/office-info`);
  };

  const handleCreateNew = () => {
    router.push(`/${currentLocale}/travel-host/overview`);
  };

  if (status === 'loading' || isLoading) {
    return <TransportHubSkeleton label={dict.common.loading} />;
  }

  if (!session) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-primary/5 to-background">
      <div className="max-w-6xl mx-auto px-4 py-12">
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full mb-6">
            <Bus className="h-5 w-5" />
            <span className="text-sm font-medium">{t.badge}</span>
          </div>
          <h1 className="text-4xl font-bold mb-4">
            {t.welcome.replace('{name}', session.user?.name || (tHub?.defaultName ?? 'Host'))}
          </h1>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            {t.manageDescription}
          </p>
        </div>

        {offices.length > 0 ? (
          <div className="space-y-8">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-semibold">{t.yourOffices}</h2>
              <Button onClick={handleCreateNew}>
                <Plus className="h-4 w-4 me-2" />
                {t.addNewOffice}
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {offices.map((office) => (
                <Card
                  key={office.id}
                  className="cursor-pointer hover:shadow-lg transition-shadow"
                  onClick={() => handleOfficeClick(office.id)}
                >
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="h-12 w-12 rounded-lg bg-primary/10 flex items-center justify-center">
                        {office.logoUrl ? (
                          <Image
                            src={office.logoUrl}
                            alt={office.name}
                            width={40}
                            height={40}
                            className="h-10 w-10 rounded object-cover"
                          />
                        ) : (
                          <Building2 className="h-6 w-6 text-primary" />
                        )}
                      </div>
                      <div className="flex gap-2">
                        {office.isVerified && (
                          <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full">
                            {t.verified}
                          </span>
                        )}
                        {!office.isActive && (
                          <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full">
                            {t.draft}
                          </span>
                        )}
                      </div>
                    </div>
                    <CardTitle className="mt-4">{office.name}</CardTitle>
                    <CardDescription>
                      {office.assemblyPoint
                        ? `${office.assemblyPoint.name}, ${office.assemblyPoint.city}`
                        : t.noLocationSet}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <span>{office._count.buses} {t.buses}</span>
                      <span>{office._count.routes} {t.routes}</span>
                    </div>
                    <Button variant="ghost" className="mt-4 w-full">
                      {t?.continueSetup ?? "Continue Setup"}
                      <ArrowRight className="h-4 w-4 ms-2 rtl:rotate-180" />
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : (
          <Card className="max-w-xl mx-auto">
            <CardHeader className="text-center">
              <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
                <Bus className="h-8 w-8 text-primary" />
              </div>
              <CardTitle>{t?.startBusiness ?? "Start Your Transport Business"}</CardTitle>
              <CardDescription>
                {t?.startDescription ??
                  "Register your transport office and start accepting online bookings. Add your buses, define routes, and reach more customers."}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-center">
              <Button
                size="lg"
                onClick={handleCreateNew}
                className="w-full sm:w-auto"
              >
                <Plus className="h-4 w-4 me-2" />
                {t?.createFirstOffice ?? "Create Your First Office"}
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="mt-16 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <span className="text-xl font-bold text-primary">1</span>
            </div>
            <h3 className="font-semibold mb-2">{t?.step1Title ?? "Add Your Office"}</h3>
            <p className="text-sm text-muted-foreground">
              {t?.step1Description ??
                "Enter your office details and select your assembly point location."}
            </p>
          </div>
          <div className="text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <span className="text-xl font-bold text-primary">2</span>
            </div>
            <h3 className="font-semibold mb-2">{t?.step2Title ?? "Add Buses & Routes"}</h3>
            <p className="text-sm text-muted-foreground">
              {t?.step2Description ??
                "Register your buses with amenities and define your routes with pricing."}
            </p>
          </div>
          <div className="text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <span className="text-xl font-bold text-primary">3</span>
            </div>
            <h3 className="font-semibold mb-2">{t?.step3Title ?? "Start Receiving Bookings"}</h3>
            <p className="text-sm text-muted-foreground">
              {t?.step3Description ??
                "Publish your office and start accepting online bookings from travelers."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
