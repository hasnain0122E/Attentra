-- Models the provider rejected as not found / retired for this account.
ALTER TABLE "Model" ADD COLUMN "unavailableAt" TIMESTAMP(3);
ALTER TABLE "Model" ADD COLUMN "unavailableReason" TEXT;
