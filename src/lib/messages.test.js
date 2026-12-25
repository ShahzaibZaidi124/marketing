// Regression guard for the owner inbox read path.
//
// The owner SELECT policies already scope the read to the owner, so
// getOwnerConversations() must send NO filter at all. A stray
// .eq("customer_id", ownerId) silently returns zero rows — the owner's own id
// never matches a customer conversation, and RLS filtering is not an error — so
// the inbox renders "No customer conversations yet" with a healthy database.
// That is exactly the failure these tests prevent from coming back.
//
// Run: node --experimental-test-module-mocks --test src/lib/messages.test.js
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const recorded = [];
const realtimeSubscriptions = [];
const subscribedChannels = [];
const removedChannels = [];

// Records every call in the PostgREST builder chain and resolves like a real
// request would. Nothing here touches the network.
const query = new Proxy({}, {
  get(_target, property) {
    if (property === "then") return (resolve) => resolve({ data: [], error: null });
    return (...args) => {
      recorded.push(`.${String(property)}(${args.map((value) => JSON.stringify(value)).join(", ")})`);
      return query;
    };
  },
});

mock.module(new URL("./supabase.js", import.meta.url), {
  exports: {
    getSupabaseClient: () => ({
      from(table) {
        recorded.push(`.from(${JSON.stringify(table)})`);
        return query;
      },
      channel(topic) {
        const channel = {
          topic,
          on(event, filter, callback) {
            realtimeSubscriptions.push({ topic, event, filter, callback });
            return channel;
          },
          subscribe(callback) {
            subscribedChannels.push({ topic, callback });
            return channel;
          },
        };
        return channel;
      },
      removeChannel(channel) {
        removedChannels.push(channel);
        return Promise.resolve("ok");
      },
    }),
  },
});

const {
  getMyConversation,
  getOwnerConversations,
  getUnreadCustomerMessages,
  mergeMessages,
  subscribeToMessageChanges,
} = await import("./messages.js");

const filterCall = /^\.(eq|neq|gt|gte|lt|lte|like|ilike|is|in|contains|containedBy|match|not|or|filter|textSearch)\(/;

test("owner inbox reads every conversation with no filter", async () => {
  recorded.length = 0;
  await getOwnerConversations();

  assert.deepEqual(recorded.filter((call) => filterCall.test(call)), [],
    `getOwnerConversations() must not filter by customer_id: RLS already restricts rows to the owner, so a customer_id filter hides every customer conversation. Sent: ${recorded.join("")}`);
  assert.ok(recorded.includes('.from("conversations")'), "must read the conversations table");
  assert.ok(
    recorded.includes('.order("last_message_at", {"ascending":false,"nullsFirst":false})'),
    "must keep ordering by last_message_at",
  );
});

test("owner unread count is filtered by role, never by customer_id", async () => {
  recorded.length = 0;
  await getUnreadCustomerMessages();

  assert.ok(recorded.includes('.from("messages")'), "must read the messages table");
  assert.ok(recorded.includes('.eq("sender_role", "customer")'), "must count customer messages");
  assert.equal(recorded.some((call) => call.startsWith('.eq("customer_id"')), false,
    "the owner unread query must not be scoped to one customer");
});

test("customer inbox stays scoped to the caller's own customer_id", async () => {
  recorded.length = 0;
  const userId = "9f1b7d3e-0000-4000-8000-000000000001";
  await getMyConversation(userId);

  assert.ok(recorded.includes('.from("conversations")'), "must read the conversations table");
  assert.deepEqual(recorded.filter((call) => filterCall.test(call)),
    [`.eq("customer_id", ${JSON.stringify(userId)})`],
    "the customer query must be scoped to the signed-in customer's own id, and to nothing else");
});

test("merges fetched and realtime messages by id and preserves read receipts", () => {
  const unread = {
    id: "message-1",
    conversation_id: "conversation-1",
    body: "Hello",
    created_at: "2026-12-26T00:00:00Z",
    read_at: null,
  };
  const read = { ...unread, read_at: "2026-12-26T00:01:00Z" };

  assert.deepEqual(mergeMessages([unread], [read, {
    id: "message-2",
    conversation_id: "conversation-1",
    body: "Reply",
    created_at: "2026-12-26T00:02:00Z",
    read_at: null,
  }]), [read, {
    id: "message-2",
    conversation_id: "conversation-1",
    body: "Reply",
    created_at: "2026-12-26T00:02:00Z",
    read_at: null,
  }]);
});

test("customer message subscriptions filter INSERT and UPDATE events to one conversation", () => {
  realtimeSubscriptions.length = 0;
  subscribedChannels.length = 0;
  removedChannels.length = 0;
  let insertedMessage;
  let updatedMessage;
  let receivedStatus;

  const unsubscribe = subscribeToMessageChanges({
    channelName: "messages:customer:customer-1:conversation-1",
    conversationId: "conversation-1",
    onInsert: (message) => { insertedMessage = message; },
    onUpdate: (message) => { updatedMessage = message; },
    onStatus: (status) => { receivedStatus = status; },
  });

  const customerSubscriptions = realtimeSubscriptions.filter(
    ({ topic }) => topic === "messages:customer:customer-1:conversation-1",
  );
  assert.deepEqual(customerSubscriptions.map(({ filter }) => filter), [
    {
      schema: "public",
      table: "messages",
      filter: "conversation_id=eq.conversation-1",
      event: "INSERT",
    },
    {
      schema: "public",
      table: "messages",
      filter: "conversation_id=eq.conversation-1",
      event: "UPDATE",
    },
  ]);

  const message = { id: "message-1", conversation_id: "conversation-1" };
  customerSubscriptions[0].callback({ new: message });
  customerSubscriptions[1].callback({ new: { ...message, read_at: "2026-12-26T00:01:00Z" } });
  subscribedChannels.find(({ topic }) => topic === "messages:customer:customer-1:conversation-1")
    .callback("SUBSCRIBED");

  assert.equal(insertedMessage, message);
  assert.equal(updatedMessage.read_at, "2026-12-26T00:01:00Z");
  assert.equal(receivedStatus, "SUBSCRIBED");
  unsubscribe();
  unsubscribe();
  assert.equal(removedChannels.length, 1);
});

test("owner inbox subscriptions rely on owner RLS and do not request a customer filter", () => {
  realtimeSubscriptions.length = 0;
  const unsubscribe = subscribeToMessageChanges({
    channelName: "messages:owner:inbox",
    onInsert: () => {},
    onUpdate: () => {},
  });

  const ownerSubscriptions = realtimeSubscriptions.filter(({ topic }) => topic === "messages:owner:inbox");
  assert.deepEqual(ownerSubscriptions.map(({ filter }) => filter), [
    { schema: "public", table: "messages", event: "INSERT" },
    { schema: "public", table: "messages", event: "UPDATE" },
  ]);
  unsubscribe();
});
