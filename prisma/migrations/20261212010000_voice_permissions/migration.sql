-- Time-limited grants expire at midnight UTC after their last permitted day.
ALTER TABLE "Voice" ADD COLUMN "permissionExpiresAt" TIMESTAMP(3),
                    ADD COLUMN "permissionDigest" TEXT;
