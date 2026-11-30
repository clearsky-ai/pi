/**
 * Microsoft Entra ID (Azure identity) auth for the `azure` provider.
 *
 * Set `AZURE_OPENAI_AUTH=entra` to authenticate with `DefaultAzureCredential` instead of an API
 * key: an `az login` session, Azure Developer CLI, VS Code, environment credentials, or a
 * managed identity when hosted. The signed-in principal needs the "Cognitive Services OpenAI
 * User" role on the resource.
 *
 * Auth resolution can't return a credential object, so it returns `AZURE_ENTRA_API_KEY` as a
 * marker in place of a key; request code swaps it for a token provider (Responses API) or a
 * fresh bearer token (Chat Completions).
 */

/** Marker standing in for an API key when the request should use Entra ID. */
export const AZURE_ENTRA_API_KEY = "<azure-entra-id>";

/** The token scope for Azure OpenAI and Azure AI Foundry. */
export const AZURE_COGNITIVE_SERVICES_SCOPE = "https://cognitiveservices.azure.com/.default";

export type AzureTokenProvider = () => Promise<string>;

let tokenProvider: Promise<AzureTokenProvider> | undefined;

/** A cached bearer-token provider over `DefaultAzureCredential`; it refreshes tokens itself. */
export function azureEntraTokenProvider(): Promise<AzureTokenProvider> {
	tokenProvider ??= import("@azure/identity").then(({ DefaultAzureCredential, getBearerTokenProvider }) =>
		getBearerTokenProvider(new DefaultAzureCredential(), AZURE_COGNITIVE_SERVICES_SCOPE),
	);
	return tokenProvider;
}

export function isAzureEntraApiKey(apiKey: string | undefined): boolean {
	return apiKey === AZURE_ENTRA_API_KEY;
}
