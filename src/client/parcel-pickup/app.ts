/**
 * SwiftBox - Parcel Pickup Demo
 * Uses EUDIPLO to verify recipient identity with minimal data
 * Requests: given_name, family_name only
 */

import {
  createVerificationRequest,
  generateVerificationUI,
  waitForSession,
  getElement,
  getSessionFromUrl,
  buildRedirectUrl,
  clearSessionFromUrl,
  isDcApiAvailable,
  verifyWithDcApi,
  type Session,
  type DcApiResult,
} from '../shared/utils';

const USE_CASE = 'parcel-pickup';

// Expected recipient (in real app, this would come from backend)
// Kept for reference - can be used in isRecipientMatch for strict matching
const _EXPECTED_RECIPIENT = {
  firstName: 'Erika',
  lastName: 'Mustermann',
};

// DOM Elements
const parcelSection = getElement<HTMLElement>('parcelSection');
const verificationSection = getElement<HTMLElement>('verificationSection');
const successSection = getElement<HTMLElement>('successSection');
const mismatchSection = getElement<HTMLElement>('mismatchSection');
const qrCodeDiv = getElement<HTMLDivElement>('qrCode');
const sameDeviceLink = getElement<HTMLDivElement>('sameDeviceLink');
const statusText = getElement<HTMLParagraphElement>('statusText');
const verifyBtn = getElement<HTMLButtonElement>('verifyBtn');
const doneBtn = document.getElementById('doneBtn');
const tryAgainBtn = document.getElementById('tryAgainBtn');
const helpBtn = document.getElementById('helpBtn');
const codeLink = document.getElementById('codeLink');

// Show one section, hide others
function showSection(section: HTMLElement): void {
  [parcelSection, verificationSection, successSection, mismatchSection].forEach((s) => {
    if (s === section) {
      s.style.display = 'block';
      s.classList.remove('hidden');
    } else {
      s.style.display = 'none';
      s.classList.add('hidden');
    }
  });
}

// Initialize
function init(): void {
  verifyBtn.addEventListener('click', handleVerify);
  doneBtn?.addEventListener('click', handleDone);
  tryAgainBtn?.addEventListener('click', handleTryAgain);
  helpBtn?.addEventListener('click', handleHelp);
  codeLink?.addEventListener('click', handleCodeLink);

  // Setup DC API toggle if available
  setupDcApiToggle();

  // Check if returning from wallet with session
  const sessionId = getSessionFromUrl();
  if (sessionId) {
    resumeSession(sessionId);
  }
}

// Setup DC API toggle checkbox
function setupDcApiToggle(): void {
  const dcApiToggle = document.getElementById('dcApiToggle') as HTMLInputElement | null;
  const dcApiOption = document.getElementById('dcApiOption');

  if (dcApiToggle && dcApiOption) {
    if (isDcApiAvailable()) {
      dcApiOption.classList.remove('hidden');
    }
  }
}

// Check if DC API mode is enabled
function isDcApiEnabled(): boolean {
  const dcApiToggle = document.getElementById('dcApiToggle') as HTMLInputElement | null;
  return dcApiToggle?.checked ?? false;
}

// Resume an existing session (from redirect)
async function resumeSession(sessionId: string): Promise<void> {
  showSection(verificationSection);
  qrCodeDiv.innerHTML = '<div class="processing-icon">🔄</div>';
  qrCodeDiv.classList.remove('has-qr');
  sameDeviceLink.classList.add('hidden');
  statusText.textContent = 'Verifying recipient...';

  try {
    const session = await waitForSession(sessionId, {
      onUpdate: (s) => {
        if (s.status === 'pending') {
          statusText.textContent = 'Waiting for wallet response...';
        } else if (s.status === 'processing') {
          statusText.textContent = 'Checking recipient name...';
        }
      },
    });

    clearSessionFromUrl();
    handleVerificationResult(session);
  } catch (error) {
    clearSessionFromUrl();
    handleError(error);
  }
}

// Handle verify button click
async function handleVerify(): Promise<void> {
  verifyBtn.disabled = true;
  verifyBtn.textContent = 'Starting verification...';

  try {
    if (isDcApiEnabled()) {
      await handleDcApiVerification();
    } else {
      await handleQrCodeVerification();
    }
  } catch (error) {
    handleError(error);
  } finally {
    verifyBtn.disabled = false;
    verifyBtn.textContent = '🪪 Verify & Open Locker';
  }
}

// Handle verification via QR code flow
async function handleQrCodeVerification(): Promise<void> {
  // Build redirect URL with {sessionId} placeholder
  const redirectUrl = buildRedirectUrl('{sessionId}');

  // Create verification request
  const result = await createVerificationRequest(USE_CASE, redirectUrl);

  // Show verification section with QR code
  showSection(verificationSection);

  // Display session ID immediately
  displaySessionIdInQrSection(result.sessionId);

  // QR code uses crossDeviceUri (no redirect), button uses uri (with redirect)
  await generateVerificationUI(
    qrCodeDiv,
    sameDeviceLink,
    result.crossDeviceUri ?? result.uri,
    result.uri
  );
  statusText.textContent = 'Scan the QR code with your EUDI Wallet';

  // Wait for verification to complete
  const session = await waitForSession(result.sessionId, {
    onUpdate: (s) => {
      if (s.status === 'pending') {
        statusText.textContent = 'Waiting for wallet response...';
      } else if (s.status === 'processing') {
        statusText.textContent = 'Checking recipient name...';
      }
    },
  });

  // Handle result
  handleVerificationResult(session);
}

// Handle verification via DC API (browser-native)
async function handleDcApiVerification(): Promise<void> {
  showSection(verificationSection);
  qrCodeDiv.innerHTML = '<div class="processing-icon">🔐</div>';
  qrCodeDiv.classList.remove('has-qr');
  sameDeviceLink.classList.add('hidden');
  statusText.textContent = 'Opening wallet...';

  // Clear session ID display for DC API (will be shown after completion)
  const qrSessionIdEl = document.getElementById('qrSessionId');
  if (qrSessionIdEl) {
    qrSessionIdEl.innerHTML = '';
  }

  const result = await verifyWithDcApi(USE_CASE, (status) => {
    statusText.textContent = status;
  });

  // Display session ID when we get the result
  displaySessionIdInQrSection(result.sessionId);

  // Handle result - convert DC API result to session format
  handleVerificationResultFromDcApi(result);
}

// Display session ID in QR section
function displaySessionIdInQrSection(sessionId: string): void {
  const qrSessionIdEl = document.getElementById('qrSessionId');
  if (qrSessionIdEl) {
    qrSessionIdEl.innerHTML = `
      <span class="label">Session ID</span>
      <span class="value">${sessionId}</span>
    `;
  }
}

// Check if name matches expected recipient
function isRecipientMatch(_session: Session): boolean {
  // For demo purposes, we'll accept any name (in real app, strict match)
  // To test mismatch flow, you could extract claims and check:
  // const claims = extractClaims(session.credentials);
  // const firstName = String(claims.given_name || claims.first_name || '').toLowerCase().trim();
  // const lastName = String(claims.family_name || claims.last_name || '').toLowerCase().trim();
  // return firstName === EXPECTED_RECIPIENT.firstName.toLowerCase() &&
  //        lastName === EXPECTED_RECIPIENT.lastName.toLowerCase();
  return true; // Always match for demo
}

// Get full name from session
function getFullName(session: Session): string {
  const claims = extractClaims(session.credentials);
  return getFullNameFromClaims(claims);
}

// Get full name from claims
function getFullNameFromClaims(claims: Record<string, unknown>): string {
  const firstName = claims.given_name || claims.first_name || '';
  const lastName = claims.family_name || claims.last_name || '';
  return `${firstName} ${lastName}`.trim();
}

// Handle verification result
function handleVerificationResult(session: Session): void {
  if (isRecipientMatch(session)) {
    showSuccess(session);
  } else {
    showMismatch(session);
  }
}

// Handle verification result from DC API
function handleVerificationResultFromDcApi(result: DcApiResult): void {
  // For demo purposes, always show success
  showSuccessFromDcApi(result);
}

// Handle errors
function handleError(error: unknown): void {
  console.error('Verification error:', error);
  let message = 'Unknown error';
  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'string') {
    message = error;
  } else if (error && typeof error === 'object' && 'message' in error) {
    message = String((error as { message: unknown }).message);
  }

  showSection(verificationSection);
  qrCodeDiv.innerHTML = '<div class="error-icon">⚠️</div>';
  qrCodeDiv.classList.remove('has-qr');
  sameDeviceLink.classList.add('hidden');
  statusText.textContent = `Error: ${message}`;
  statusText.classList.add('error');
}

// Show success state
function showSuccess(session: Session): void {
  showSection(successSection);
  const claims = extractClaims(session.credentials);
  displaySuccessContent(claims, false, session.sessionId);
}

// Show success state from DC API
function showSuccessFromDcApi(result: DcApiResult): void {
  showSection(successSection);
  const claims = extractClaims(result.credentials);
  displaySuccessContent(claims, true, result.sessionId);
}

// Display success content
function displaySuccessContent(
  claims: Record<string, unknown>,
  isDcApi: boolean,
  sessionId?: string
): void {
  // Write the verified name on the parcel label
  const parcelBox = document.getElementById('parcelBox');
  const parcelRecipient = document.getElementById('parcelRecipient');
  const fullName = getFullNameFromClaims(claims);
  if (parcelBox && parcelRecipient) {
    parcelRecipient.textContent = fullName;
    parcelBox.classList.toggle('hidden', !fullName);
  }

  const verifiedDataEl = document.getElementById('verifiedData');
  if (verifiedDataEl) {
    verifiedDataEl.innerHTML = '';

    const firstName = claims.given_name || claims.first_name;
    const lastName = claims.family_name || claims.last_name;

    if (firstName) {
      const item = document.createElement('div');
      item.className = 'verified-item';
      item.innerHTML = `
        <span class="label">First Name</span>
        <span class="value">✓ ${firstName}</span>
      `;
      verifiedDataEl.appendChild(item);
    }

    if (lastName) {
      const item = document.createElement('div');
      item.className = 'verified-item';
      item.innerHTML = `
        <span class="label">Last Name</span>
        <span class="value">✓ ${lastName}</span>
      `;
      verifiedDataEl.appendChild(item);
    }

    // Issuer of the presented PID
    if (claims.iss) {
      const item = document.createElement('div');
      item.className = 'verified-item';
      item.innerHTML = `
        <span class="label">Issued by</span>
        <span class="value">${claims.iss}</span>
      `;
      verifiedDataEl.appendChild(item);
    }

    // Match status
    const status = document.createElement('div');
    status.className = 'verified-item';
    status.innerHTML = `
      <span class="label">Recipient Match</span>
      <span class="value">✓ Confirmed</span>
    `;
    verifiedDataEl.appendChild(status);

    // Add DC API indicator if applicable
    if (isDcApi) {
      const method = document.createElement('div');
      method.className = 'verified-item';
      method.innerHTML = `
        <span class="label">Method</span>
        <span class="value">DC API (Browser Native)</span>
      `;
      verifiedDataEl.appendChild(method);
    }

    // Add session ID for debugging
    if (sessionId) {
      const sessionItem = document.createElement('div');
      sessionItem.className = 'verified-item';
      sessionItem.innerHTML = `
        <span class="label">Session ID</span>
        <span class="value" style="font-family: monospace; font-size: 0.75rem;">${sessionId}</span>
      `;
      verifiedDataEl.appendChild(sessionItem);
    }
  }
}

// Show mismatch state
function showMismatch(session: Session): void {
  showSection(mismatchSection);

  const verifiedNameEl = document.getElementById('verifiedName');
  if (verifiedNameEl) {
    verifiedNameEl.textContent = getFullName(session);
  }
}

// Merge claim values from all presented credentials into one object
function extractClaims(credentials?: Array<Record<string, unknown>>): Record<string, unknown> {
  const claims: Record<string, unknown> = {};
  if (!credentials) return claims;
  for (const credential of credentials) {
    const values = credential.values as Array<Record<string, unknown>> | undefined;
    if (values) {
      for (const valueSet of values) {
        Object.assign(claims, valueSet);
      }
    }
  }
  return claims;
}

// Handle code link
function handleCodeLink(e: Event): void {
  e.preventDefault();
  const code = prompt('Enter your pickup code from SMS:');
  if (code) {
    alert(
      `Code "${code}" entered.\n\nIn a real system, this would verify via SMS code instead of wallet.`
    );
  }
}

// Handle try again
function handleTryAgain(): void {
  showSection(parcelSection);
}

// Handle help
function handleHelp(): void {
  alert(
    'SwiftBox Customer Support\n\n📞 Hotline: 0800-SWIFT-BOX\n📧 Email: support@swiftbox.example\n\nOur team is available 24/7 to assist you.'
  );
}

// Handle done button
function handleDone(): void {
  window.location.href = '../';
}

// Start the app
init();
