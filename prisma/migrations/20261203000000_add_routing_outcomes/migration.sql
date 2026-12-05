-- Self-improving routing, step 1: outcome collection.
-- ExecutionAttempt: one row per provider attempt (real latency / error stats).
-- RequestOutcome: one row per request (explicit feedback + implicit signals).

CREATE TABLE "ExecutionAttempt" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "modelId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "errorCode" TEXT,
    "finishReason" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExecutionAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RequestOutcome" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "executedModelId" TEXT,
    "taskType" TEXT,
    "complexity" "Complexity",
    "rating" INTEGER,
    "ratingSource" TEXT,
    "comment" TEXT,
    "ratedAt" TIMESTAMP(3),
    "errored" BOOLEAN NOT NULL DEFAULT false,
    "fallbackUsed" BOOLEAN NOT NULL DEFAULT false,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "contentFiltered" BOOLEAN NOT NULL DEFAULT false,
    "regenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RequestOutcome_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExecutionAttempt_requestId_attemptNumber_key" ON "ExecutionAttempt"("requestId", "attemptNumber");
CREATE INDEX "ExecutionAttempt_modelId_createdAt_idx" ON "ExecutionAttempt"("modelId", "createdAt");
CREATE UNIQUE INDEX "RequestOutcome_requestId_key" ON "RequestOutcome"("requestId");
CREATE INDEX "RequestOutcome_executedModelId_createdAt_idx" ON "RequestOutcome"("executedModelId", "createdAt");

ALTER TABLE "ExecutionAttempt" ADD CONSTRAINT "ExecutionAttempt_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RequestOutcome" ADD CONSTRAINT "RequestOutcome_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
