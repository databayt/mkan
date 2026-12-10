-- Broker lead subscriptions: who pays for which zones, and which tenants each one was sent.
-- Additive only: two new tables.

CREATE TABLE "BrokerSubscription" (
    "id" TEXT NOT NULL,
    "brokerId" TEXT NOT NULL,
    "zoneSlugs" TEXT[],
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freeUntil" TIMESTAMP(3) NOT NULL,
    "paidUntil" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "remindedFor" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerSubscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubscriptionLead" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "tenantKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionLead_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BrokerSubscription_brokerId_key" ON "BrokerSubscription"("brokerId");

CREATE UNIQUE INDEX "SubscriptionLead_subscriptionId_tenantKey_key" ON "SubscriptionLead"("subscriptionId", "tenantKey");

ALTER TABLE "BrokerSubscription" ADD CONSTRAINT "BrokerSubscription_brokerId_fkey" FOREIGN KEY ("brokerId") REFERENCES "Broker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SubscriptionLead" ADD CONSTRAINT "SubscriptionLead_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "BrokerSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
