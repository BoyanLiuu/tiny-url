-- Project 24 · tiny-url · the `clicks` table. ARCHITECTURE §3, §5.
--
-- Fully generated: every column and index here is expressible in the schema
-- DSL, so unlike `links` there is no hand-written half. `pnpm db:diff`
-- produced all of it and this file is that output plus this comment.
--
-- EVERY ENRICHMENT COLUMN IS NULLABLE AND STAYS NULL UNTIL STEP 8. Step 5
-- writes a row carrying only its link and its timestamp — the redirect cannot
-- ship without somewhere to write, and the acceptance check is a count going
-- up. They are declared now rather than added later because §3 already
-- specifies them and one migration beats a table the next step alters.
--
-- They remain nullable after step 8 too: enrichment reads request headers, and
-- an absent header is an ordinary case rather than an error. A direct visit
-- has no `referer`, and a client outside Vercel's edge has no
-- `x-vercel-ip-country`.
--
-- `ON DELETE CASCADE` is §3's rule, and it is what makes an alias claimable
-- again: delete removes the link outright, its clicks go with it, and nothing
-- is left pointing at a row nobody can see.

SET search_path TO "tiny_url";

-- CreateTable
CREATE TABLE "clicks" (
    "id" TEXT NOT NULL,
    "link_id" TEXT NOT NULL,
    "ts" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "country" VARCHAR(2),
    "referrer_host" TEXT,
    "device_type" TEXT,
    "os" TEXT,
    "browser" TEXT,
    "ip_hash" TEXT,

    CONSTRAINT "clicks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
--
-- §3: powers every per-link time query, and `ts DESC` because every one of
-- them asks for the most recent first. Postgres indexes the primary key and
-- never the foreign key, so nothing would have created this.
CREATE INDEX "clicks_link_id_ts_idx" ON "clicks"("link_id", "ts" DESC);

-- AddForeignKey
ALTER TABLE "clicks" ADD CONSTRAINT "clicks_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
