-- Dixlen social seed: 6 groups (owner alice) + memberships + 1 DM thread.
-- Idempotent: safe to re-run (group rows upsert description+tag on slug
-- conflict — the 'home-cooking' slug already existed with different text;
-- memberships use ON CONFLICT DO NOTHING, the DM uses a NOT EXISTS check).
-- Run:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/seed-social.sql
--        (DATABASE_URL read from ../.env the same way scripts/backup-db.sh
--        does — never print it.)
-- Requires migration 0002 (conversations/messages, groups.tag) applied.

-- ------------------------------------------------------------------
-- 6 groups, all owned by alice.
-- ------------------------------------------------------------------
INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'photography', 'Photography', 'Share your shots, get honest feedback, and learn the craft together.', 'Photos & cameras', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'indie-music', 'Indie Music', 'New finds, deep cuts, and the songs you can''t stop replaying.', 'Bands & playlists', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'home-cooking', 'Home Cooking', 'Weeknight dinners, weekend projects, and recipes worth stealing.', 'Recipes & food', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'book-club', 'Book Club', 'One book a month, zero pressure, plenty of strong opinions.', 'Reading together', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'diy-makers', 'DIY & Makers', 'Wood, wires, 3D prints, and everything in between.', 'Build it yourself', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

INSERT INTO groups (slug, name, description, tag, visibility, owner_id)
SELECT 'film-club', 'Film Club', 'What to watch next, and what to argue about after.', 'Movies & series', 'public', u.id
FROM users u WHERE u.username = 'alice'
ON CONFLICT (slug) DO UPDATE SET description = EXCLUDED.description, tag = EXCLUDED.tag;

-- ------------------------------------------------------------------
-- Memberships: alice (admin, as owner) + bob (member) in Photography,
-- Book Club, DIY & Makers. Alice is admin of all 6 as owner.
-- ------------------------------------------------------------------
INSERT INTO group_memberships (group_id, user_id, role)
SELECT g.id, u.id, 'admin'
FROM groups g CROSS JOIN users u
WHERE g.slug IN ('photography', 'indie-music', 'home-cooking', 'book-club', 'diy-makers', 'film-club')
  AND u.username = 'alice'
ON CONFLICT (group_id, user_id) DO NOTHING;

INSERT INTO group_memberships (group_id, user_id, role)
SELECT g.id, u.id, 'member'
FROM groups g CROSS JOIN users u
WHERE g.slug IN ('photography', 'book-club', 'diy-makers')
  AND u.username = 'bob'
ON CONFLICT (group_id, user_id) DO NOTHING;

-- ------------------------------------------------------------------
-- 1 DM thread alice <-> bob with the 3 spec messages. If a 2-party
-- thread already exists (a concurrent run seeded one with different
-- text), append the 3 spec messages to it instead of creating a
-- second thread — POST /conversations assumes at most one 2-party
-- thread per pair. Each message inserts only if its exact body from
-- that author is not already in the thread, so re-runs are safe.
-- ------------------------------------------------------------------
DO $$
DECLARE
    conv_id UUID;
    alice_id UUID;
    bob_id UUID;
BEGIN
    SELECT id INTO alice_id FROM users WHERE username = 'alice';
    SELECT id INTO bob_id FROM users WHERE username = 'bob';
    IF alice_id IS NULL OR bob_id IS NULL THEN
        RAISE NOTICE 'seed-social: alice or bob missing, skipping DM seed';
        RETURN;
    END IF;

    SELECT c.id INTO conv_id FROM conversations c
    JOIN conversation_participants a ON a.conversation_id = c.id AND a.user_id = alice_id
    JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id = bob_id
    WHERE (SELECT COUNT(*) FROM conversation_participants WHERE conversation_id = c.id) = 2
    LIMIT 1;

    IF conv_id IS NULL THEN
        INSERT INTO conversations DEFAULT VALUES RETURNING id INTO conv_id;
        INSERT INTO conversation_participants (conversation_id, user_id)
        VALUES (conv_id, alice_id), (conv_id, bob_id);
    ELSE
        RAISE NOTICE 'seed-social: alice<->bob conversation already exists, appending spec messages';
    END IF;

    INSERT INTO messages (conversation_id, author_id, body, created_at)
    SELECT conv_id, bob_id, 'Hey Alice, did you see the new Photography group?', now() - interval '2 hours'
    WHERE NOT EXISTS (SELECT 1 FROM messages WHERE conversation_id = conv_id AND author_id = bob_id AND body = 'Hey Alice, did you see the new Photography group?');
    INSERT INTO messages (conversation_id, author_id, body, created_at)
    SELECT conv_id, alice_id, 'Yes! Just joined. The shots in there are great.', now() - interval '1 hour 55 minutes'
    WHERE NOT EXISTS (SELECT 1 FROM messages WHERE conversation_id = conv_id AND author_id = alice_id AND body = 'Yes! Just joined. The shots in there are great.');
    INSERT INTO messages (conversation_id, author_id, body, created_at)
    SELECT conv_id, bob_id, 'Post your bookshelf photo there, it deserves an audience.', now() - interval '1 hour 50 minutes'
    WHERE NOT EXISTS (SELECT 1 FROM messages WHERE conversation_id = conv_id AND author_id = bob_id AND body = 'Post your bookshelf photo there, it deserves an audience.');
END $$;

-- Verification output (counts only, no credentials).
SELECT 'groups' AS what, COUNT(*) AS n FROM groups
UNION ALL SELECT 'memberships', COUNT(*) FROM group_memberships
UNION ALL SELECT 'conversations', COUNT(*) FROM conversations
UNION ALL SELECT 'messages', COUNT(*) FROM messages;
SELECT slug, name, tag FROM groups ORDER BY slug;
