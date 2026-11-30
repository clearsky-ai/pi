import { AZURE_ENTRA_API_KEY, azureEntraTokenProvider, isAzureEntraApiKey } from "../api/azure-entra.ts";
import { resolveAzureBaseUrl, resolveDeploymentName } from "../api/azure-openai-config.ts";
import { azureOpenAIResponsesApi } from "../api/azure-openai-responses.lazy.ts";
import { lazyStream } from "../api/lazy.ts";
import { openAICompletionsApi } from "../api/openai-completions.lazy.ts";
import { envApiKeyAuth } from "../auth/helpers.ts";
import type { ApiKeyAuth } from "../auth/types.ts";
import { createProvider, type Provider } from "../models.ts";
import type { Api, Model, ProviderStreams, StreamOptions } from "../types.ts";
import { AZURE_MODELS } from "./azure.models.ts";

function resolveAzureModel(model: Model<Api>, options: StreamOptions | undefined): Model<Api> {
	return { ...model, baseUrl: resolveAzureBaseUrl(model, options) };
}

/** Send the deployment name as the request's model, keeping `model.id` as the catalog id. */
function withDeploymentName<T extends StreamOptions>(model: Model<Api>, options: T | undefined): T | undefined {
	const deploymentName = resolveDeploymentName(model, options);
	if (deploymentName === model.id) return options;
	return {
		...options,
		onPayload: async (payload, payloadModel) => {
			const params = { ...(payload as object), model: deploymentName };
			return (await options?.onPayload?.(params, payloadModel)) ?? params;
		},
	} as T;
}

const keyAuth = envApiKeyAuth("Azure OpenAI API key", ["AZURE_OPENAI_API_KEY"]);

/**
 * An API key (stored or AZURE_OPENAI_API_KEY), or Microsoft Entra ID when
 * AZURE_OPENAI_AUTH=entra: an `az login` session or a managed identity, through
 * DefaultAzureCredential (see azure-entra.ts). A stored key still wins.
 */
const azureAuth: ApiKeyAuth = {
	name: "Azure OpenAI API key or Entra ID",
	login: keyAuth.login,
	resolve: async (input) => {
		if (input.credential?.key) return keyAuth.resolve(input);
		const mode = await input.ctx.env("AZURE_OPENAI_AUTH");
		input.signal.throwIfAborted();
		if (mode?.trim().toLowerCase() === "entra") {
			return { auth: { apiKey: AZURE_ENTRA_API_KEY }, source: "Entra ID (AZURE_OPENAI_AUTH=entra)" };
		}
		return keyAuth.resolve(input);
	},
};

/** Chat Completions sends the key as a bearer token, so Entra ID swaps in a fresh token. */
async function withEntraToken<T extends StreamOptions>(options: T | undefined): Promise<T | undefined> {
	if (!isAzureEntraApiKey(options?.apiKey)) return options;
	const token = await (await azureEntraTokenProvider())();
	return { ...options, apiKey: token } as T;
}

/**
 * Resolve the Azure endpoint and deployment before dispatch, inside `lazyStream` so an
 * unconfigured endpoint errors on the stream instead of throwing out of `stream()`.
 */
function azureStreams(streams: ProviderStreams): ProviderStreams {
	return {
		stream: (model, context, options) =>
			lazyStream(model, async () =>
				streams.stream(
					resolveAzureModel(model, options),
					context,
					withDeploymentName(model, await withEntraToken(options)),
				),
			),
		streamSimple: (model, context, options) =>
			lazyStream(model, async () =>
				streams.streamSimple(
					resolveAzureModel(model, options),
					context,
					withDeploymentName(model, await withEntraToken(options)),
				),
			),
	};
}

export function azureProvider(): Provider<"azure-openai-responses" | "openai-completions"> {
	return createProvider({
		id: "azure",
		name: "Azure",
		auth: { apiKey: azureAuth },
		models: Object.values(AZURE_MODELS),
		api: {
			"azure-openai-responses": azureOpenAIResponsesApi(),
			"openai-completions": azureStreams(openAICompletionsApi()),
		},
	});
}
