import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const events = sqliteTable(
  "events",
  {
    id: text("id").primaryKey(),
    partyName: text("party_name").notNull(),
    partyKey: text("party_key").notNull(),
    eventDate: text("event_date").notNull(),
    venueName: text("venue_name").notNull(),
    venueAddress: text("venue_address"),
    osmPlaceId: text("osm_place_id"),
    menuUrl: text("menu_url"),
    menuLinks: text("menu_links").notNull().default("[]"),
    mealType: text("meal_type").notNull().default("dinner"),
    invitedGuests: text("invited_guests").notNull().default("[]"),
    restaurantEmail: text("restaurant_email"),
    responseDeadline: text("response_deadline"),
    organizerUserId: text("organizer_user_id"),
    organizerEmail: text("organizer_email"),
    brandColor: text("brand_color").notNull().default("#173f32"),
    logoUrl: text("logo_url"),
    starters: text("starters").notNull(),
    mains: text("mains").notNull(),
    desserts: text("desserts").notNull(),
    hotDrinks: text("hot_drinks").notNull(),
    accessSalt: text("access_salt").notNull(),
    accessHash: text("access_hash").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("idx_events_party_date").on(table.partyKey, table.eventDate),
    index("idx_events_organizer_user_id").on(table.organizerUserId),
  ],
);

export const venueCache = sqliteTable("venue_cache", {
  queryKey: text("query_key").primaryKey(),
  responseJson: text("response_json").notNull(),
  cachedAt: integer("cached_at").notNull(),
});

export const providerState = sqliteTable("provider_state", {
  id: text("id").primaryKey(),
  lastRequestAt: integer("last_request_at").notNull(),
});

export const providerDailyUsage = sqliteTable("provider_daily_usage", {
  id: text("id").primaryKey(),
  usageDate: text("usage_date").notNull(),
  requestCount: integer("request_count").notNull().default(0),
});

export const menuDocuments = sqliteTable(
  "menu_documents",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_menu_documents_owner_user_id").on(table.ownerUserId)],
);

export const menuDocumentChunks = sqliteTable(
  "menu_document_chunks",
  {
    documentId: text("document_id").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    data: text("data").notNull(),
  },
  (table) => [primaryKey({ columns: [table.documentId, table.chunkIndex] })],
);

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    emailKey: text("email_key").notNull(),
    displayName: text("display_name").notNull(),
    passwordSalt: text("password_salt").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [uniqueIndex("idx_users_email_key").on(table.emailKey)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_sessions_user_id").on(table.userId), index("idx_sessions_expires_at").on(table.expiresAt)],
);

export const authRateLimits = sqliteTable("auth_rate_limits", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
});

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id").notNull(),
    guestName: text("guest_name").notNull(),
    guestKey: text("guest_key").notNull(),
    guestEmail: text("guest_email"),
    starter: text("starter").notNull(),
    main: text("main").notNull(),
    dessert: text("dessert").notNull(),
    hotDrink: text("hot_drink").notNull(),
    dietaryNotes: text("dietary_notes").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("idx_orders_event_guest").on(table.eventId, table.guestKey),
    index("idx_orders_event_id").on(table.eventId),
  ],
);
