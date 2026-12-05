-- Self-improving routing, step 3: stored routing model artifacts.
CREATE TABLE "RoutingArtifact" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "metrics" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoutingArtifact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RoutingArtifact_name_key" ON "RoutingArtifact"("name");
