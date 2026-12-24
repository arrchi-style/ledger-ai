-- The AI's answer per user and description, so a name goes to the model once. Deleted with
-- the user. Rows for names no longer in "other" are simply not shown.

-- CreateTable
CREATE TABLE "category_suggestions" (
    "user_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "category" "Category",
    "dismissed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "category_suggestions_pkey" PRIMARY KEY ("user_id","description")
);

-- AddForeignKey
ALTER TABLE "category_suggestions" ADD CONSTRAINT "category_suggestions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

