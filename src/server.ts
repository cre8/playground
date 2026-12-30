/**
 * EUDIPLO Playground Server (Standalone)
 *
 * Express.js server that handles API requests for all demo use cases.
 * Uses @eudiplo/sdk-core for all EUDIPLO interactions.
 * Serves static files from the public directory.
 */

import express, { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EudiploClient, credentialOfferControllerGetOffer } from '@eudiplo/sdk-core';
import 'dotenv/config';
import { eudimonArena } from './eudimon-arena';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration from environment variables
const config = {
  port: Number.parseInt(process.env.PORT || '8080', 10),
  eudiploUrl: process.env.EUDIPLO_URL || 'http://localhost:3000',
  clientId: process.env.CLIENT_ID || 'root',
  clientSecret: process.env.CLIENT_SECRET || 'root',
  mdlPreferredAuthServer: process.env.MDL_PREFERRED_AUTH_SERVER || 'name',
  mdlAttributeProviderId: process.env.MDL_ATTRIBUTE_PROVIDER_ID || 'claims-provider',
  chainedAuthServer: process.env.CHAINED_AUTH_SERVER || 'chained-auth',
  // Origin the playground pages are served from. EUDIPLO binds DC API
  // presentations to it, so it never comes from the request
  publicOrigin: new URL(process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || '8080'}`)
    .origin,
  // Comma-separated use case IDs (page paths) to list on the index page, empty lists all
  indexUseCases: (process.env.INDEX_USE_CASES || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
};

// Use case configurations - map use case ID to presentation config
const USE_CASES: Record<string, { presentationConfigId: string; name: string }> = {
  'alcohol-shop': {
    presentationConfigId: 'age-over-16',
    name: 'Alcohol Shop - Age Verification',
  },
  'club-overasking': {
    presentationConfigId: 'age-over-18-overasking',
    name: 'Club Nocturne - Over-asking Age Verification',
  },
  'bank-onboarding': {
    presentationConfigId: 'playground-pid',
    name: 'Bank Onboarding - Identity Verification',
  },
  'sim-activation': {
    presentationConfigId: 'sim-activation-pid',
    name: 'SIM Activation - Identity Verification (TKG §172)',
  },
  'museum-discount': {
    presentationConfigId: 'resident-city',
    name: 'Museum Discount - Berlin Residency Verification',
  },
  'parcel-pickup': {
    presentationConfigId: 'name-only',
    name: 'Parcel Pickup - Recipient Verification',
  },
  'job-portal': {
    presentationConfigId: 'diploma',
    name: 'Job Portal - Diploma Verification',
  },
  'job-portal-full': {
    presentationConfigId: 'diploma-pid',
    name: 'Job Portal - Diploma and Identity Verification',
  },
  'masters-application': {
    presentationConfigId: 'masters-application-diploma-pid',
    name: 'Masters Application - Diploma and Identity Verification',
  },
  'sports-shop': {
    presentationConfigId: 'loyalty-card',
    name: 'Sports Shop - Member Discount',
  },
  'drive-orange': {
    presentationConfigId: 'driving-license',
    name: 'DriveOrange - Mobile Driving License Verification',
  },
  'supplier-onboarding': {
    presentationConfigId: 'datev-pid',
    name: 'Supplier Onboarding - DATEV Company + PID',
  },
  'event-access': {
    presentationConfigId: 'event-access-pid',
    name: 'Event Access - PID Verification for Event Attestation',
  },
  'crisis-helper': {
    presentationConfigId: 'crisis-helper',
    name: 'Crisis Helper Registration - PID + First Aid Certificate or Ehrenamtskarte',
  },
  'eudimon-arena': {
    presentationConfigId: 'eudimon-battle',
    name: 'EUDIMON Arena - Send out an EUDIMON',
  },
  // Wallets answer a DCQL query with the first matching option, so the arena
  // lets the player pick the move and requests exactly that one
  'eudimon-move-1': { presentationConfigId: 'eudimon-move-1', name: 'EUDIMON Arena - Move 1' },
  'eudimon-move-2': { presentationConfigId: 'eudimon-move-2', name: 'EUDIMON Arena - Move 2' },
  'eudimon-move-3': { presentationConfigId: 'eudimon-move-3', name: 'EUDIMON Arena - Move 3' },
  'eudimon-move-4': { presentationConfigId: 'eudimon-move-4', name: 'EUDIMON Arena - Move 4' },
  // A winner holds a starter and Zaptero, so Zaptero has requests of its own
  'eudimon-battle-zaptero': {
    presentationConfigId: 'eudimon-battle-zaptero',
    name: 'EUDIMON Arena - Send out Zaptero',
  },
  'eudimon-zaptero-move-1': {
    presentationConfigId: 'eudimon-zaptero-move-1',
    name: 'EUDIMON Arena - Zaptero Move 1',
  },
  'eudimon-zaptero-move-2': {
    presentationConfigId: 'eudimon-zaptero-move-2',
    name: 'EUDIMON Arena - Zaptero Move 2',
  },
  'eudimon-zaptero-move-3': {
    presentationConfigId: 'eudimon-zaptero-move-3',
    name: 'EUDIMON Arena - Zaptero Move 3',
  },
  'eudimon-zaptero-move-4': {
    presentationConfigId: 'eudimon-zaptero-move-4',
    name: 'EUDIMON Arena - Zaptero Move 4',
  },
};

// Issuance use case configurations
type FlowType = 'authorization_code' | 'pre_authorized_code';
type CredentialClaimDefinition =
  | { type: 'inline'; claims: Record<string, unknown> }
  | { type: 'attributeProvider'; attributeProviderId: string };

const ISSUANCE_USE_CASES: Record<
  string,
  {
    credentialConfigId: string;
    name: string;
    flow: FlowType;
    preferredAuthServer?: string;
    defaultCredentialClaims?: Record<string, CredentialClaimDefinition>;
  }
> = {
  pid: {
    credentialConfigId: 'pid',
    name: 'Personal ID (PID)',
    flow: 'pre_authorized_code',
  },
  'university-diploma': {
    credentialConfigId: 'university-diploma',
    name: 'University Diploma',
    flow: 'authorization_code',
    preferredAuthServer: config.chainedAuthServer,
  },
  'loyalty-card': {
    credentialConfigId: 'loyalty-card',
    name: 'Loyalty/Membership Card',
    flow: 'pre_authorized_code',
  },
  'event-access-attestation': {
    credentialConfigId: 'event-access-attestation',
    name: 'Event Access Attestation',
    flow: 'pre_authorized_code',
  },
  'honorary-engagement-card': {
    credentialConfigId: 'honorary',
    name: 'Honorary Engagement Card',
    flow: 'pre_authorized_code',
  },
  'first-aid-certificate': {
    credentialConfigId: 'first-aid',
    name: 'First Aid Certificate',
    flow: 'pre_authorized_code',
  },
  // One config per starter, so every EUDIMON gets its own card in the wallet
  'eudimon-ferndon': {
    credentialConfigId: 'eudimon-ferndon',
    name: 'EUDIMON Starter Ferndon',
    flow: 'pre_authorized_code',
  },
  'eudimon-cindrex': {
    credentialConfigId: 'eudimon-cindrex',
    name: 'EUDIMON Starter Cindrex',
    flow: 'pre_authorized_code',
  },
  'eudimon-ripplo': {
    credentialConfigId: 'eudimon-ripplo',
    name: 'EUDIMON Starter Ripplo',
    flow: 'pre_authorized_code',
  },
  // eudimon-zaptero is missing on purpose: only the arena referee issues it,
  // for a battle it saw won (src/eudimon-arena.ts)
  'mdl-issuance': {
    credentialConfigId: 'mdl',
    name: 'Mobile Driving Licence (mDL)',
    flow: 'authorization_code',
    preferredAuthServer: config.mdlPreferredAuthServer,
    defaultCredentialClaims: {
      mdl: {
        type: 'attributeProvider',
        attributeProviderId: config.mdlAttributeProviderId,
      },
    },
  },
};

// Create Express app
const app = express();
app.disable('x-powered-by');
// The playground runs behind one reverse proxy (Traefik). Take the client IP from
// X-Forwarded-For, otherwise the rate limiter puts all visitors in one bucket.
app.set('trust proxy', 1);

// Rate limiting for API endpoints
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 120, // 120 requests per minute
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

// Apply rate limiting to API routes
app.use('/api/', apiLimiter);

// Middleware
app.use(express.json());

// CORS middleware
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

// Handle CORS preflight
app.options('/{*any}', (_req: Request, res: Response) => {
  res.sendStatus(200);
});

// Health check endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// Singleton EUDIPLO client - reuses access token across requests
let eudiploClient: EudiploClient | null = null;

function getClient(): EudiploClient {
  eudiploClient ??= new EudiploClient({
    baseUrl: config.eudiploUrl,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  });
  return eudiploClient;
}

// Detect stale keep-alive socket errors from undici
function isSocketError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    error.message === 'fetch failed' &&
    (error as any).cause?.code === 'UND_ERR_SOCKET'
  );
}

// Retry once on socket errors by resetting the client singleton so a fresh
// connection is established. This handles the common case where undici tries
// to reuse a keep-alive connection that the backend has already closed.
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isSocketError(error)) {
      eudiploClient = null; // force new connection on next getClient() call
      return fn();
    }
    throw error;
  }
}

interface IssuanceOffer {
  uri: string;
  sessionId: string;
  /** Request data for navigator.credentials.create(), missing if it could not be built */
  dcApiOffer?: Record<string, unknown>;
}

// Load a metadata document of an issuer or authorization server. The ones EUDIPLO
// hosts are read from EUDIPLO_URL, its public URL may not be reachable from here
async function fetchMetadata(
  wellKnown: string,
  issuer: string,
  credentialIssuer: string
): Promise<Record<string, unknown>> {
  const { origin, pathname } = new URL(issuer);
  const base =
    origin === new URL(credentialIssuer).origin ? config.eudiploUrl.replace(/\/+$/, '') : origin;
  const response = await fetch(`${base}/.well-known/${wellKnown}${pathname.replace(/\/$/, '')}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`Metadata of ${issuer} answered HTTP ${response.status}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

// Build the DC API request data (protocol openid4vci-v1): the credential offer by
// value plus the metadata, which wallets read from the request instead of fetching
// it. The offer comes from the session, because fetching the credential_offer_uri
// would use it up and break the QR code.
async function buildDcApiOffer(sessionId: string): Promise<Record<string, unknown> | undefined> {
  try {
    const { offer } = await getClient().getSession(sessionId);
    if (!offer) {
      throw new Error('The session has no credential offer');
    }
    const credentialIssuer = offer.credential_issuer as string;
    const offeredIds = offer.credential_configuration_ids as string[];
    const grants = (offer.grants ?? {}) as Record<string, { authorization_server?: string }>;

    const issuerMetadata = await fetchMetadata(
      'openid-credential-issuer',
      credentialIssuer,
      credentialIssuer
    );
    const authorizationServer =
      Object.values(grants).find((grant) => grant.authorization_server)?.authorization_server ??
      (issuerMetadata.authorization_servers as string[] | undefined)?.[0] ??
      credentialIssuer;
    const authorizationServerMetadata = await fetchMetadata(
      'oauth-authorization-server',
      authorizationServer,
      credentialIssuer
    );

    return {
      ...offer,
      credential_issuer_metadata: {
        ...issuerMetadata,
        // Only the offered credentials, to keep the request small
        credential_configurations_supported: Object.fromEntries(
          Object.entries(
            (issuerMetadata.credential_configurations_supported ?? {}) as Record<string, unknown>
          ).filter(([id]) => offeredIds.includes(id))
        ),
      },
      authorization_server_metadata: authorizationServerMetadata,
    };
  } catch (error) {
    // The QR code and the wallet link work without it
    console.warn('No DC API request for the credential offer:', error);
    return undefined;
  }
}

async function createIssuanceOffer(options: {
  credentialConfigurationIds: string[];
  claims?: Record<string, Record<string, unknown>>;
  credentialClaims?: Record<string, CredentialClaimDefinition>;
  flow: FlowType;
  txCode?: string;
  authorizationServer?: string;
}): Promise<IssuanceOffer> {
  await getClient().authenticate();

  const credentialClaims =
    options.credentialClaims ??
    (options.claims
      ? Object.fromEntries(
          Object.entries(options.claims).map(([configId, claims]) => [
            configId,
            {
              type: 'inline',
              claims,
            },
          ])
        )
      : undefined);

  const response = await credentialOfferControllerGetOffer({
    body: {
      response_type: 'uri',
      credentialConfigurationIds: options.credentialConfigurationIds,
      credentialClaims,
      flow: options.flow,
      tx_code: options.flow === 'pre_authorized_code' ? options.txCode : undefined,
      authorization_server: options.authorizationServer,
    },
  });

  if (!response.data) {
    throw new Error('Failed to create issuance offer');
  }

  return {
    uri: response.data.uri,
    sessionId: response.data.session,
    dcApiOffer: await buildDcApiOffer(response.data.session),
  };
}

function decodeJwtPayload<T = Record<string, unknown>>(jwt: string): T {
  const parts = jwt.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid JWT format');
  }

  const payload = parts[1];
  const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
  const jsonPayload = atob(base64);
  return JSON.parse(jsonPayload) as T;
}

function extractResponseUriFromRequestObject(requestObject: string): string {
  const requestPayload = decodeJwtPayload<{ response_uri?: string }>(requestObject);

  if (!requestPayload.response_uri) {
    throw new Error('No response_uri found in request object');
  }

  return requestPayload.response_uri;
}

// API Routes

// GET /api/use-cases - List available use cases
app.get('/api/use-cases', (_req: Request, res: Response) => {
  res.json(
    Object.entries(USE_CASES).map(([id, cfg]) => ({
      id,
      name: cfg.name,
    }))
  );
});

// POST /api/verify - Create a presentation request
app.post('/api/verify', async (req: Request, res: Response) => {
  try {
    const { useCase, redirectUri } = req.body as {
      useCase: string;
      redirectUri?: string;
    };
    const useCaseConfig = USE_CASES[useCase];

    if (!useCaseConfig) {
      res.status(400).json({ error: `Unknown use case: ${useCase}` });
      return;
    }

    // Create the presentation request
    const { uri, crossDeviceUri, sessionId } = await withRetry(() =>
      getClient().createPresentationRequest({
        configId: useCaseConfig.presentationConfigId,
        redirectUri,
        origin: config.publicOrigin,
      })
    );

    // Return both URIs:
    // - uri: for same-device flow (deep link button) with redirect after completion
    // - crossDeviceUri: for cross-device flow (QR code) without redirect
    res.json({ uri, crossDeviceUri, sessionId });
  } catch (error: any) {
    console.error('API Error (verify):', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

// Generate a random transaction code (numeric, 4-6 digits)
function generateTxCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function generateHonoraryCardId(): string {
  const now = Date.now().toString();
  const randomPart = Math.floor(Math.random() * 1_000_000)
    .toString()
    .padStart(6, '0');
  return `${now}${randomPart}`;
}

// POST /api/issue - Create a credential issuance offer
app.post('/api/issue', async (req: Request, res: Response) => {
  try {
    const { credentialId, claims, credentialClaims, useTxCode, preferredAuthServer } = req.body as {
      credentialId: string;
      claims?: Record<string, unknown>;
      credentialClaims?: Record<string, CredentialClaimDefinition>;
      useTxCode?: boolean;
      preferredAuthServer?: string;
    };
    const issuanceUseCase = ISSUANCE_USE_CASES[credentialId];

    if (!issuanceUseCase) {
      res.status(400).json({ error: `Unknown credential: ${credentialId}` });
      return;
    }

    // Generate transaction code if requested
    const txCode = useTxCode ? generateTxCode() : undefined;
    const selectedAuthServer = preferredAuthServer || issuanceUseCase.preferredAuthServer;

    const claimPayload: Record<string, unknown> = claims ? { ...claims } : {};
    if (credentialId === 'honorary-engagement-card') {
      const providedCardId = claimPayload.card_id;
      claimPayload.card_id =
        typeof providedCardId === 'string' && providedCardId.trim().length > 0
          ? providedCardId.trim()
          : generateHonoraryCardId();
    }

    const effectiveCredentialClaims =
      credentialClaims ??
      issuanceUseCase.defaultCredentialClaims ??
      (Object.keys(claimPayload).length > 0
        ? {
            [issuanceUseCase.credentialConfigId]: {
              type: 'inline' as const,
              claims: claimPayload,
            },
          }
        : undefined);

    // Create the issuance offer
    const { uri, sessionId, dcApiOffer } = await withRetry(() =>
      createIssuanceOffer({
        credentialConfigurationIds: [issuanceUseCase.credentialConfigId],
        credentialClaims: effectiveCredentialClaims,
        flow: issuanceUseCase.flow,
        txCode,
        authorizationServer: selectedAuthServer,
      })
    );

    res.json({
      uri,
      sessionId,
      txCode,
      dcApiOffer,
      cardId:
        credentialId === 'honorary-engagement-card' ? String(claimPayload.card_id) : undefined,
    });
  } catch (error: any) {
    console.error('API Error (issue):', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

// GET /api/session/:id - Get session status
app.get('/api/session/:id', async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.id);

    const session = await withRetry(() => getClient().getSession(sessionId));

    // Only return safe data (no raw credentials)
    res.json({
      sessionId,
      status: session.status,
      credentials: session.credentials,
    });
  } catch (error: any) {
    console.error('API Error (session):', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

// DC API Routes (Digital Credentials API - browser-native verification)

// Response URIs of the DC API sessions this server started, so /complete only
// posts to EUDIPLO URIs it handed out and never to a URI chosen by the caller
const DC_API_SESSION_TTL_MS = 10 * 60 * 1000;
const dcApiSessions = new Map<string, { responseUri: string; expiresAt: number }>();

function rememberDcApiSession(sessionId: string, responseUri: string): void {
  const now = Date.now();
  for (const [id, entry] of dcApiSessions) {
    if (entry.expiresAt <= now) {
      dcApiSessions.delete(id);
    }
  }
  dcApiSessions.set(sessionId, { responseUri, expiresAt: now + DC_API_SESSION_TTL_MS });
}

// Hand out a session's response URI once, so a wallet response is submitted only once
function takeDcApiResponseUri(sessionId: string): string | undefined {
  const entry = dcApiSessions.get(sessionId);
  dcApiSessions.delete(sessionId);
  return entry && entry.expiresAt > Date.now() ? entry.responseUri : undefined;
}

// POST /api/dc-api/start - Create a DC API presentation request
app.post('/api/dc-api/start', async (req: Request, res: Response) => {
  try {
    const { useCase } = req.body as { useCase: string };
    const useCaseConfig = USE_CASES[useCase];

    if (!useCaseConfig) {
      res.status(400).json({ error: `Unknown use case: ${useCase}` });
      return;
    }

    // Create DC API request using the class API (credentials stay on server)
    const session = await getClient().createDcApiPresentationRequest({
      configId: useCaseConfig.presentationConfigId,
      origin: config.publicOrigin,
    });

    if (!session.requestObject) {
      throw new Error('Session does not contain a requestObject');
    }

    rememberDcApiSession(session.id, extractResponseUriFromRequestObject(session.requestObject));

    // Return safe data to browser (no credentials exposed)
    res.json({
      requestObject: session.requestObject,
      sessionId: session.id,
    });
  } catch (error: any) {
    console.error('API Error (dc-api/start):', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

// POST /api/dc-api/complete - Complete DC API verification with wallet response
app.post('/api/dc-api/complete', async (req: Request, res: Response) => {
  try {
    const { sessionId, walletResponse } = req.body as {
      sessionId: string;
      walletResponse: { response?: string; error?: string; error_description?: string } | string;
    };

    if (typeof sessionId !== 'string' || !walletResponse) {
      res.status(400).json({ error: 'Missing sessionId or walletResponse' });
      return;
    }

    const responseUri = takeDcApiResponseUri(sessionId);
    if (!responseUri) {
      res.status(400).json({ error: 'Unknown or expired DC API session' });
      return;
    }

    const submitResponse = await fetch(responseUri, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(typeof walletResponse === 'string' ? { response: walletResponse } : walletResponse),
        sendResponse: true,
      }),
    });

    if (!submitResponse.ok) {
      const errorText = await submitResponse.text();
      throw new Error(`Failed to submit presentation: ${submitResponse.status} ${errorText}`);
    }

    const result = await submitResponse.json();

    res.json(result);
  } catch (error: any) {
    console.error('API Error (dc-api/complete):', error);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
});

// EUDIMON arena: the server referees the battles and issues Zaptero to winners
app.use(
  '/api/eudimon',
  eudimonArena({
    getSession: (sessionId) => withRetry(() => getClient().getSession(sessionId)),
    createRewardOffer: (claims) =>
      withRetry(() =>
        createIssuanceOffer({
          credentialConfigurationIds: ['eudimon-zaptero'],
          claims: { 'eudimon-zaptero': claims },
          flow: 'pre_authorized_code',
        })
      ),
  })
);

// Serve static files from public directory
const publicDir = path.resolve(__dirname, '..', 'public');
const indexFile = path.join(publicDir, 'index.html');

// Drop the index page cards not listed in INDEX_USE_CASES, and the groups left empty
async function renderIndex(): Promise<string> {
  const html = await readFile(indexFile, 'utf8');
  if (config.indexUseCases.length === 0) {
    return html;
  }
  return html
    .replaceAll(/<a [^>]*data-use-case="([^"]+)"[^>]*>[\s\S]*?<\/a>\s*/g, (card, id: string) =>
      config.indexUseCases.includes(id) ? card : ''
    )
    .replaceAll(/<section class="use-case-group">[\s\S]*?<\/section>\s*/g, (group) =>
      group.includes('data-use-case=') ? group : ''
    );
}

async function sendIndex(res: Response): Promise<void> {
  res.type('html').send(await renderIndex());
}

if (config.indexUseCases.length > 0) {
  readFile(indexFile, 'utf8').then((html) => {
    const known = new Set([...html.matchAll(/data-use-case="([^"]+)"/g)].map((m) => m[1]));
    const unknown = config.indexUseCases.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      console.warn(`⚠️  INDEX_USE_CASES contains unknown use cases: ${unknown.join(', ')}`);
    }
  });
}

app.get(['/', '/index.html'], (_req: Request, res: Response, next: NextFunction) => {
  sendIndex(res).catch(next);
});

app.use(express.static(publicDir));

// Fallback to index.html for SPA-like behavior (serve index.html for directories)
app.get('/{*any}', (req: Request, res: Response) => {
  const requestPath = req.path;

  // Files with extensions are handled by express.static, return 404 for missing files
  if (requestPath.includes('.')) {
    res.status(404).send('Not Found');
    return;
  }

  // Sanitize path to prevent path traversal attacks
  // path.normalize removes redundant separators and resolves . and .. segments
  const normalizedPath = path.normalize(requestPath).replace(/^(\.\.[/\\])+/, '');
  const indexPath = path.resolve(publicDir, normalizedPath.slice(1), 'index.html');

  // Ensure the resolved path is still within publicDir (prevent path traversal)
  if (!indexPath.startsWith(publicDir)) {
    res.status(403).send('Forbidden');
    return;
  }

  res.sendFile(indexPath, (err) => {
    if (err) {
      // Fallback to main index.html
      sendIndex(res).catch(() => res.status(500).send('Internal Server Error'));
    }
  });
});

// Start server
app.listen(config.port, () => {
  console.log(`🎮 EUDIPLO Playground running at http://localhost:${config.port}`);
  console.log(`📡 EUDIPLO Backend: ${config.eudiploUrl}`);
  console.log(`🔒 DC API expected origin: ${config.publicOrigin}`);
});
