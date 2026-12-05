-- Self-improving routing, step 2: measured model quality from the eval set.
CREATE TABLE "ModelQualityPrior" (
    "id" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "samples" INTEGER NOT NULL,
    "meanScore" DOUBLE PRECISION NOT NULL,
    "passRate" DOUBLE PRECISION NOT NULL,
    "meanCostUsd" DOUBLE PRECISION NOT NULL,
    "meanLatencyMs" INTEGER NOT NULL,
    "evalRunId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModelQualityPrior_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ModelQualityPrior_modelId_taskType_difficulty_key" ON "ModelQualityPrior"("modelId", "taskType", "difficulty");
CREATE INDEX "ModelQualityPrior_taskType_difficulty_idx" ON "ModelQualityPrior"("taskType", "difficulty");
