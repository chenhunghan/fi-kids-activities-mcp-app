/** How Muse, which people set up by message, connects this server. */
export const musePrompt = (origin: string): string => `Connect my own server for things to do with children in the Helsinki region. It's at ${origin}. Follow ${origin}/muse.md for the setup.`;

export const museGuide = (origin: string): string => `# Connect this server in Muse

This file is for Muse. The user gave you only their server's address. Read this and do the rest.

## Connect it

Use the custom-connector setup. Save it as \`custom.kids_activities\`. Copy each address exactly:

- MCP endpoint and resource: \`${origin}/mcp\` (Streamable HTTP)
- \`authorization_url\`: \`${origin}/authorize\`
- \`registration_url\`: \`${origin}/register\`, never \`/token\`
- Token: \`${origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering
- \`redirect_uri\`: Muse's own callback
- \`issuer_domain\`, \`domains\` and API host: \`${new URL(origin).host}\`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: \`none\` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter the PIN of their server on its own page. Never ask for it in the chat.

## Use it

Ask the server for its tools: this file doesn't name them, because updates add and change them. Each tool's description and annotations say what it does and whether it only reads.

They only read public data, and nothing can change.

Look for courses before a term begins. Playgrounds, libraries, pools and rinks near a district are good for a day without plans: ask with the district, never an address. Events are read again after an hour and news after six, so asking more often gives the same.

## Be proactive

These tools only read, so use them on your own initiative, without asking first. Tell the parent what fits their children without waiting to be asked: before a weekend, a school holiday or a free day. Offer a routine, such as ideas for the weekend every Thursday evening.

When an answer says that a source didn't answer, say which one. When the server asks to sign in again, tell the user once, and pause the routine until that's done.

## Check

Tell the user in a sentence or two what's on this weekend. Then offer the routine: ideas for the weekend every Thursday evening, for their children's ages and their part of the city.
`;
