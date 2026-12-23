-- Strict rate limits shared by every function instance (Vercel runs many, each with its own
-- memory). One row per key and fixed window; old windows are deleted by the daily cron.

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key","window_start")
);
