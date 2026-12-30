# Security Specification - Anime Story Studio

## Data Invariants
1. A story must have a `userId` that matches the authenticated user.
2. A story must have between 1 and 5 characters.
3. Each character must have a name, description, and a valid `artStyle` from the allowed list.
4. Scenes cannot be modified directly once created, except by adding new scenes to the list.
5. All IDs must be strictly alphanumeric.

## The Dirty Dozen Payloads
1. **Identity Theft**: User A tries to create a story with `userId: "userB"`.
2. **Ghost Field**: Adding `isAdmin: true` to the story document.
3. **Array Explosion**: Creating a story with 10,000 characters to crash the UI or increase storage costs.
4. **Invalid Style**: Setting `artStyle: "Real Life"` (not in enum).
5. **ID Poisoning**: Using a 1MB string as the `storyId`.
6. **Timeline Fraud**: Setting a future `createdAt` date from the client.
7. **Cross-User Leak**: Authenticated User A tries to `get` User B's private story.
8. **Malicious Content**: Putting a script tag in the `content` field (handled by UI, but rule should check size).
9. **Zero-Byte Name**: Character name with zero length.
10. **Orphaned Write**: Creating a scene without a parent story (though scenes are embedded in this schema, so this would be a malformed update).
11. **Type Mismatch**: Sending a number where an array of scenes is expected.
12. **Status Shortcut**: (Not applicable here as there are no terminal states yet, but let's say "System-only" scene generation).

## Test Runner (Draft)
```typescript
// firestore.rules.test.ts (simplified logic)
// - expect(create(userA, {userId: 'userB'})).toBeDenied()
// - expect(create(userA, {characters: Array(100).fill({})})).toBeDenied()
```
