ALTER TABLE "User" RENAME TO "user";
ALTER TABLE "user" RENAME CONSTRAINT "User_pkey" TO "user_pkey";
ALTER INDEX "User_email_key" RENAME TO "user_email_key";
