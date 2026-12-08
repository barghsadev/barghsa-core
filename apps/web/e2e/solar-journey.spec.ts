import { wizardLeaveText } from '@barghsa/i18n/form-navigation';
import { selectAddressLocation } from './address-location-fixture';
import { routePostalRecords } from './solar-postal-record-fixture';
import { setSolarShipmentDate } from './solar-postal-form-fixture';
import { setFixedCalendarTime } from './fixed-calendar-time';
import { tSolar as solarCopy } from '@barghsa/i18n/solar';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { solarIntakeText } from '@barghsa/i18n/solar-intake';
import { t as appCopy } from '@barghsa/i18n/app';
import { tSolar } from '@barghsa/i18n/solar';
import { t } from '@barghsa/i18n/app';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { contractText } from '@barghsa/i18n/contracts';
import AxeBuilder from '@axe-core/playwright';
import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import { addressWorkspaceText } from '../src/pages/address-workspace-text.js';
import { test, expect } from './upload-fixture';
import { documentText as documentCopy } from '../../../packages/i18n/src/documents';
import { solarContractReview, type SolarCommand } from './solar-contract-issue-form-fixture';
import { fullNavigation } from './navigation-fixture';
import { approveRiskConfirmation, approveSolarRequestReview } from './confirmation-fixture';
import { checkRoutePresentation, checkChoiceTarget } from './route-presentation';

const profileId = '11111111-1111-4111-8111-111111111111';
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith('solar request moves')) return;
  await page.addInitScript(() => localStorage.setItem('barghsa.locale', 'en'));
});

const requestId = '22222222-2222-4222-8222-222222222222';
const documentId = '33333333-3333-4333-8333-333333333333';
const submittedAt = '2026-09-23T10:00:00.000Z';

for (const locale of ['en', 'fa'] as const)
  test(`solar request moves from customer upload through staff review and postal receipt (${locale})`, async ({
    page,
    uploadReceiver,
  }, info) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    let draft: Record<string, unknown> | null = null;
    let requestStatus = 'submitted';
    let documentStatus = 'Uploading';
    let staffDocumentStatus = 'pending';
    let postalStatus = 'waiting_for_shipment';
    let isStaff = false;
    let operatingContext: 'customer' | 'staff' = 'customer';
    let shipment: Record<string, unknown> | null = null;
    let reviewedContract: SolarCommand | null = null;
    let issuedContract: Record<string, unknown> | null = null;
    const contractId = '66666666-6666-4666-8666-666666666666';
    const invoiceId = '77777777-7777-4777-8777-777777777777';
    const templateVersionId = '55555555-5555-4555-8555-555555555555';
    const submissions: Array<Record<string, unknown>> = [];
    const submissionBodies: Array<string | null> = [];
    let releaseFirstSubmission!: () => void;
    const firstSubmission = new Promise<void>((resolve) => {
      releaseFirstSubmission = resolve;
    });
    const document = {
      id: documentId,
      profileId,
      businessRecordType: 'solar_request',
      businessRecordId: requestId,
      contractVersionId: null,
      contractRole: null,
      category: 'document',
      originalName: 'site-plan.pdf',
      detectedMime: 'application/pdf',
      sizeBytes: 8,
      uploadedBy: 'buyer',
      uploadedByType: 'customer',
      supersedesDocumentId: null,
      rejectionReason: null,
      reviewComment: null,
      revision: 3,
      checksum: 'a'.repeat(64),
      createdAt: submittedAt,
      updatedAt: submittedAt,
    };

    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/upload/policy/*', (route) =>
      route.fulfill({
        json: documentUploadPolicy(new URL(route.request().url()).pathname.split('/').at(-1)),
      })
    );
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: { isStaff, operatingContext, userId: 'buyer', requiresTosAcceptance: false },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [{ id: profileId, profileType: 'INDIVIDUAL', title: 'Buyer' }],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/profiles/verification-status', (route) =>
      route.fulfill({
        json: {
          activeProfileId: profileId,
          profileStatus: 'ACTIVE',
          verificationRequired: true,
          isVerified: true,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) =>
      route.fulfill({
        json: {
          addresses: [
            {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              profileId,
              provinceId: '33333333-3333-4333-8333-333333333333',
              cityId: '44444444-4444-4444-8444-444444444444',
              fullAddress: 'Household installation site',
              postalCode: '1234567890',
              mainAddress: true,
            },
          ],
        },
      })
    );
    await page.route('**/api/solar/requests/draft?*', (route) => {
      if (route.request().method() === 'PUT') {
        draft = route.request().postDataJSON() as Record<string, unknown>;
        return route.fulfill({ json: { ...draft, updatedAt: submittedAt } });
      }
      return route.fulfill({
        json: {
          currentStep: draft?.currentStep ?? 1,
          data: draft?.data ?? null,
          updatedAt: draft ? submittedAt : null,
        },
      });
    });
    await page.route('**/api/solar/requests/review', (route) =>
      route.fulfill({
        status: 201,
        json: {
          hash: 'a'.repeat(64),
          data: {
            submission: route.request().postDataJSON(),
            siteAddress: 'Household installation site',
            siteAddressSnapshot: {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              province_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              city_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              full_address: 'Household installation site',
              postal_code: '1234567890',
            },
            agreementVersion: 'solar-construction-request-v1',
            agreementText: 'شرایط ثبت قرارداد را می‌پذیرم.',
            createsContract: false,
            createsInvoice: false,
          },
        },
      })
    );
    await page.route('**/api/solar/requests', async (route) => {
      expect(route.request().method()).toBe('POST');
      submissions.push(route.request().postDataJSON() as Record<string, unknown>);
      submissionBodies.push(route.request().postData());
      draft = null;
      if (submissions.length === 1) {
        await firstSubmission;
        return route.fulfill({ status: 201, json: { requestId } }).catch(() => {});
      }
      if (submissions.length === 2)
        return route.fulfill({ status: 201, json: { requestId: 'malformed-receipt' } });
      return route.fulfill({ status: 201, json: { requestId } });
    });
    await page.route(`**/api/solar/requests/${requestId}`, (route) =>
      route.fulfill({
        json: {
          request: {
            id: requestId,
            profile_id: profileId,
            status: requestStatus,
            status_reason: null,
            support_path: null,
            contract_id: issuedContract ? contractId : null,
            contract_published: false,
            initial_invoice_id: issuedContract ? invoiceId : null,
            building_type: 'building_apartment',
            grid_type: 'off_grid',
            bill_identifier: null,
            property_form: 'villa',
            structural_frame: 'concrete',
            building_completion_date: '2020-01-01',
            total_units: null,
            site_category: null,
            installation_surface: null,
            usable_area_sqm: null,
            site_address: 'Household installation site',
            site_relationship: null,
            site_description: null,
            agreement_version: '2026-09',
            agreement_snapshot: 'Construction terms',
            agreement_accepted_at: submittedAt,
            submitted_at: submittedAt,
          },
        },
      })
    );
    await page.route(`**/api/solar/requests/${requestId}/documents`, (route) =>
      route.fulfill({
        json: {
          guidance: {
            en: 'Upload a site plan.',
            fa: 'نقشه سایت را بارگذاری کنید.',
            suggestions: [],
          },
          requestedDocuments: [],
        },
      })
    );
    await page.route(`**/api/solar/requests/${requestId}/documents/complete`, (route) => {
      const input = route.request().postDataJSON();
      expect(input).toEqual({ allDocumentsUploaded: true, idempotencyKey: expect.any(String) });
      expect(documentStatus).toBe('Available');
      requestStatus = 'documents_under_review';
      return route.fulfill({
        json: { status: requestStatus, requestId, idempotencyKey: input.idempotencyKey },
      });
    });
    await page.route('**/api/documents?*', (route) =>
      route.fulfill({
        json: {
          documents: documentStatus === 'Uploading' ? [] : [{ ...document, state: documentStatus }],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/documents', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        profileId,
        businessRecordType: 'solar_request',
        businessRecordId: requestId,
        fileName: 'site-plan.pdf',
      });
      return route.fulfill({
        status: 201,
        json: {
          document: { ...document, state: 'Uploading', revision: 1 },
          upload: { presignedUrl: uploadReceiver.url, headers: { 'If-None-Match': '*' } },
        },
      });
    });
    await page.route(`**/api/documents/${documentId}/confirm`, (route) => {
      expect(uploadReceiver.uploads).toHaveLength(1);
      expect(uploadReceiver.uploads[0]?.body.toString()).toBe('%PDF-1.7');
      documentStatus = 'Available';
      return route.fulfill({ json: { ...document, state: documentStatus } });
    });
    await page.route(`**/api/documents/${documentId}`, (route) =>
      route.fulfill({ json: { ...document, state: documentStatus, history: [] } })
    );
    await page.route('**/api/admin/solar/document-review-queue', (route) =>
      route.fulfill({
        json: {
          documents:
            requestStatus === 'documents_under_review' && staffDocumentStatus === 'pending'
              ? [
                  {
                    id: 'review-1',
                    request_id: requestId,
                    document_id: documentId,
                    file_name: document.originalName,
                    uploaded_by: 'buyer',
                    uploaded_by_name: 'Buyer',
                    uploaded_at: submittedAt,
                    staff_status: staffDocumentStatus,
                  },
                ]
              : [],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/admin/solar/requests', (route) =>
      route.fulfill({
        json: {
          requests: [
            {
              id: requestId,
              profile_id: profileId,
              profile_name: 'Buyer',
              status: requestStatus,
              building_type: 'building_apartment',
              document_count: 1,
              created_at: submittedAt,
            },
          ],
          nextBefore: null,
        },
      })
    );
    await page.route(`**/api/admin/solar/requests/${requestId}/documents`, (route) =>
      route.fulfill({
        json: {
          request: { id: requestId, profile_id: profileId, status: requestStatus },
          documents: [
            {
              id: 'review-1',
              document_id: documentId,
              file_name: document.originalName,
              staff_status: staffDocumentStatus,
              staff_reason: null,
              uploaded_by: 'buyer',
              uploaded_at: submittedAt,
              state: documentStatus,
              revision: document.revision,
            },
          ],
          requestedDocuments: [],
        },
      })
    );
    await page.route('**/api/admin/solar/document-guidance', (route) =>
      route.fulfill({
        json: { en: 'Upload a site plan.', fa: 'نقشه سایت را بارگذاری کنید.', suggestions: [] },
      })
    );
    await page.route(
      `**/api/admin/solar/requests/${requestId}/documents/${documentId}/approve`,
      (route) => {
        expect(route.request().postDataJSON()).toEqual({ expectedRevision: document.revision });
        expect(requestStatus).toBe('documents_under_review');
        staffDocumentStatus = 'approved';
        documentStatus = 'Approved';
        document.revision++;
        return route.fulfill({ json: { ...document, state: documentStatus } });
      }
    );
    const setReviewHash = 'b'.repeat(64);
    await page.route(
      `**/api/admin/solar/requests/${requestId}/documents/review-set-decision`,
      (route) => {
        expect(route.request().postDataJSON()).toEqual({ decision: 'advance' });
        return route.fulfill({
          json: {
            hash: setReviewHash,
            scope: {
              action: 'solar.documents.advance',
              profileId,
              resourceId: requestId,
            },
            data: {
              requestId,
              currentStatus: 'documents_under_review',
              documents: [
                {
                  documentId,
                  fileName: document.originalName,
                  staffStatus: staffDocumentStatus,
                  state: documentStatus,
                },
              ],
              existingRequests: [],
              decision: 'advance',
              description: null,
              nextStatus: 'waiting_for_postal_submission',
              createsContract: false,
              createsInvoice: false,
            },
          },
        });
      }
    );
    await page.route(`**/api/admin/solar/requests/${requestId}/documents/advance`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ expectedReviewHash: setReviewHash });
      expect(staffDocumentStatus).toBe('approved');
      requestStatus = 'waiting_for_postal_submission';
      return route.fulfill({ json: { status: requestStatus } });
    });
    const postalRecord = () => ({
      id: requestId,
      profile_id: profileId,
      profile_name: 'Buyer',
      request_status: requestStatus,
      postal_status: postalStatus,
      courier: shipment?.courier,
      tracking_number: shipment?.trackingNumber,
      send_date: shipment?.sendDate,
      receipt_image_id: null,
      staff_notes: null,
      created_at: submittedAt,
    });
    await routePostalRecords(page, () => [postalRecord()]);
    await page.route('**/api/admin/solar/postal-queue?*', (route) =>
      route.fulfill({
        json: {
          requests:
            (postalStatus === 'shipped' || postalStatus === 'received') &&
            requestStatus !== 'contract_created'
              ? [postalRecord()]
              : [],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/admin/solar/postal-guidance', (route) =>
      route.fulfill({
        json: {
          en: 'Mail the originals.',
          fa: 'اصل مدارک را پست کنید.',
          destinationAddress: 'Solar office',
          contactDetails: '',
          originals: [],
        },
      })
    );
    const postalReviewHash = 'a'.repeat(64);
    await page.route(`**/api/admin/solar/requests/${requestId}/postal/review`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ decision: 'received' });
      return route.fulfill({
        json: {
          hash: postalReviewHash,
          data: {
            requestId,
            currentRequestStatus: 'waiting_for_postal_submission',
            currentPostalStatus: 'shipped',
            courier: 'Post office',
            trackingNumber: 'TRACK-123',
            sendDate: new Date().toISOString().slice(0, 10),
            receiptImageId: null,
            reason: null,
            postalOutcome: 'received',
            requestOutcome: 'postal_documents_received',
          },
        },
      });
    });
    await page.route(
      `**/api/admin/solar/requests/${requestId}/postal/confirm-received`,
      (route) => {
        expect(route.request().postDataJSON()).toEqual({ expectedReviewHash: postalReviewHash });
        expect(postalStatus).toBe('shipped');
        postalStatus = 'received';
        requestStatus = 'postal_documents_received';
        return route.fulfill({ json: { status: postalStatus, requestStatus } });
      }
    );
    const staffRequestPath = `/api/admin/solar/requests/${requestId}`;
    const finalReviewHash = 'e'.repeat(64);
    const contractReviewHash = 'f'.repeat(64);
    await page.route(`**${staffRequestPath}/start-final-review`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(requestStatus).toBe('postal_documents_received');
      expect(postalStatus).toBe('received');
      requestStatus = 'final_review';
      return route.fulfill({ json: { status: requestStatus } });
    });
    await page.route(`**${staffRequestPath}/final-decision/review`, (route) => {
      expect(requestStatus).toBe('final_review');
      expect(route.request().postDataJSON()).toEqual({ decision: 'approve' });
      return route.fulfill({
        json: {
          hash: finalReviewHash,
          data: {
            requestId,
            currentStatus: requestStatus,
            postalStatus,
            trackingNumber: shipment?.trackingNumber,
            reason: null,
            outcome: 'approved',
          },
        },
      });
    });
    await page.route(`**${staffRequestPath}/final-approve`, (route) => {
      expect(requestStatus).toBe('final_review');
      expect(route.request().postDataJSON()).toEqual({ expectedReviewHash: finalReviewHash });
      requestStatus = 'approved';
      return route.fulfill({ json: { status: requestStatus } });
    });
    await page.route(`**${staffRequestPath}/contract-options`, (route) => {
      expect(requestStatus).toBe('approved');
      return route.fulfill({
        json: {
          templates: [
            {
              version_id: templateVersionId,
              name: 'Solar construction template',
              version_number: 3,
            },
          ],
          documents: [],
        },
      });
    });
    await page.route(`**${staffRequestPath}/create-contract/review`, (route) => {
      expect(requestStatus).toBe('approved');
      reviewedContract = route.request().postDataJSON() as SolarCommand;
      return route.fulfill({
        json: { ...solarContractReview(requestId, reviewedContract), hash: contractReviewHash },
      });
    });
    await page.route(`**${staffRequestPath}/create-contract`, (route) => {
      expect(requestStatus).toBe('approved');
      expect(postalStatus).toBe('received');
      expect(route.request().headers()['x-csrf-token']).toBe('solar-contract-csrf');
      issuedContract = route.request().postDataJSON() as Record<string, unknown>;
      expect(issuedContract).toEqual({
        ...reviewedContract,
        expectedReviewHash: contractReviewHash,
      });
      requestStatus = 'contract_created';
      return route.fulfill({
        json: { status: requestStatus, contractId, invoiceIds: [invoiceId] },
      });
    });
    await page.route(`**/api/solar/requests/${requestId}/postal`, (route) =>
      route.fulfill({
        json: {
          requestStatus,
          guidance: {
            en: 'Mail the originals.',
            fa: 'اصل مدارک را پست کنید.',
            destinationAddress: 'Solar office',
            contactDetails: '',
            originals: [],
          },
          postal: {
            status: postalStatus,
            courier: shipment?.courier ?? null,
            tracking_number: shipment?.trackingNumber ?? null,
            send_date: shipment?.sendDate ?? null,
            receipt_image_id: shipment?.receiptImageId ?? null,
            staff_notes: null,
          },
        },
      })
    );
    await page.route(`**/api/solar/requests/${requestId}/postal/shipment`, (route) => {
      shipment = route.request().postDataJSON() as Record<string, unknown>;
      postalStatus = 'shipped';
      return route.fulfill({ json: { status: 'shipped' } });
    });

    await page.goto('/solar/requests/new');

    await expect(page.getByRole('heading', { name: solarCopy('title', locale) })).toBeVisible();
    await expect(
      page.getByRole('radiogroup', { name: solarCopy('instruction', locale), exact: true })
    ).toHaveAttribute('aria-required', 'true');
    for (const key of ['completionDate', 'address'])
      await expect(page.getByLabel(solarCopy(key, locale), { exact: true })).toHaveAttribute(
        'aria-required',
        'true'
      );
    const propertyForm = page.getByRole('radiogroup', {
      name: solarCopy('propertyForm', locale),
      exact: true,
    });
    const frame = page.getByRole('radiogroup', {
      name: solarCopy('structuralFrame', locale),
      exact: true,
    });
    await expect(propertyForm).toHaveAttribute('aria-required', 'true');
    await expect(frame).toHaveAttribute('aria-required', 'true');
    const units = page.getByLabel(solarCopy('totalUnits', locale), { exact: true });
    const next = page.getByRole('button', {
      name: appCopy('onboarding.type.continue', locale),
      exact: true,
    });
    await expect(propertyForm.locator('input:checked')).toHaveCount(0);
    await expect(frame.locator('input:checked')).toHaveCount(0);
    await expect(units).toHaveCount(0);
    const apartment = propertyForm.locator('input[value="apartment"]');
    await apartment.check();
    await expect(units).toHaveAttribute('aria-required', 'true');
    await apartment.press('ArrowDown');
    await expect(propertyForm.locator('input[value="villa"]')).toBeChecked();
    await expect(units).toHaveCount(0);
    const completion = page.getByLabel(solarCopy('completionDate', locale));
    await expect(completion).toHaveAccessibleDescription(
      solarIntakeText('completionDateCalendar', locale)
    );
    await next.click();
    await expect(frame.getByRole('radio').first()).toBeFocused();
    await expect(frame).toHaveAttribute('aria-invalid', 'true');
    await expect(frame.getByRole('alert')).toHaveText(
      solarIntakeText('chooseStructuralFrame', locale)
    );
    await page.reload();
    await propertyForm.locator('input[value="villa"]').check();
    await frame.locator('input[value="steel"]').check();
    await expect(completion).not.toHaveAttribute('aria-invalid', 'true');
    await completion.focus();
    await next.click();
    await expect(completion).toBeFocused();
    await expect(completion).toHaveAttribute('aria-invalid', 'true');
    await expect(completion).toHaveAccessibleDescription(
      solarIntakeText('completionDateRequired', locale)
    );
    await completion.click();
    const calendar = page.getByRole('dialog', { name: solarCopy('completionDate', locale) });
    await calendar
      .locator('select[class*="years_dropdown"]')
      .selectOption(locale === 'fa' ? '1398' : '2020');
    await calendar
      .locator('select[class*="months_dropdown"]')
      .selectOption(locale === 'fa' ? '9' : '0');
    await calendar
      .locator('[role=gridcell]:not([data-outside]) button')
      .filter({ hasText: locale === 'fa' ? /^۱۱$/ : /^1$/ })
      .click();
    await expect(completion).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#solar-completion-hint time')).toHaveAttribute(
      'datetime',
      '2020-01-01'
    );
    if (locale === 'fa') {
      await expect(page.locator('#solar-completion-hint time')).toHaveText('۱۱ دی ۱۳۹۸');
    }
    await checkRoutePresentation(page, info, locale);
    await next.click();
    const connection = page.getByRole('radiogroup', {
      name: solarCopy('gridType', locale),
      exact: true,
    });
    await expect(connection).toHaveAttribute('aria-required', 'true');
    const onGrid = connection.getByRole('radio', { name: solarCopy('onGrid', locale) });
    const offGrid = connection.getByRole('radio', { name: solarCopy('offGrid', locale) });
    const bill = page.getByLabel(solarCopy('billIdentifier', locale), { exact: true });
    const reviewRequest = page.getByRole('button', {
      name: solarCopy('reviewTitle', locale),
      exact: true,
    });
    await expect(onGrid).not.toBeChecked();
    await expect(offGrid).not.toBeChecked();
    await expect(bill).toHaveCount(0);
    expect(draft?.data).toMatchObject({ gridType: '' });
    await reviewRequest.click();
    await expect(onGrid).toBeFocused();
    await expect(connection).toHaveAccessibleDescription(solarIntakeText('chooseGridType', locale));
    await onGrid.check();
    await expect(bill).toHaveAttribute('aria-required', 'true');
    await reviewRequest.click();
    await expect(bill).toBeFocused();
    await expect(bill).toHaveAttribute('aria-invalid', 'true');
    await expect(bill).toHaveAccessibleDescription(solarIntakeText('billFormat', locale));
    await bill.fill('۰۱۲۳۴-۵۶۷۸-۹۰۱۲۳');
    await bill.blur();
    await expect(bill).toHaveValue('01234567890123');
    await expect(bill).toHaveAttribute('aria-invalid', 'true');
    await bill.fill('۰۱۲۳۴-۵۶۷۸-۹۰۱۲');
    await expect(bill).toHaveValue('0123456789012');
    await offGrid.check();
    await expect(bill).toHaveCount(0);
    await expect(connection).toHaveAccessibleDescription(solarIntakeText('offGridOutage', locale));
    await page.getByRole('button', { name: solarCopy('saveDraft', locale) }).click();
    await expect(
      page.getByRole('status').filter({ hasText: solarCopy('draftSaved', locale) })
    ).toBeVisible();
    expect(draft?.data).toMatchObject({
      propertyForm: 'villa',
      structuralFrame: 'steel',
      gridType: 'off_grid',
      billIdentifier: '0123456789012',
    });

    await page.reload();
    await expect(page).toHaveURL(/step=2$/);
    await expect(offGrid).toBeChecked();
    await page
      .getByRole('button', { name: appCopy('electricity.order.back', locale), exact: true })
      .click();
    await expect(propertyForm.locator('input[value="villa"]')).toBeChecked();
    await expect(frame.locator('input[value="steel"]')).toBeChecked();
    await expect(page.locator('#solar-completion-hint time')).toHaveAttribute(
      'datetime',
      '2020-01-01'
    );
    await completion.click();
    await calendar.locator('[role=gridcell][aria-selected="true"] button').click();
    await expect(completion).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#solar-completion-hint time')).toHaveAttribute(
      'datetime',
      '2020-01-01'
    );
    await page
      .getByRole('button', { name: appCopy('onboarding.type.continue', locale), exact: true })
      .click();
    const agreement = page.getByLabel(solarCopy('agreement', locale));
    await expect(agreement).toHaveAttribute('aria-required', 'true');
    await reviewRequest.click();
    await expect(agreement).toBeFocused();
    await expect(agreement).toHaveAttribute('aria-invalid', 'true');
    await expect(agreement).toHaveAccessibleDescription(solarIntakeText('acceptAgreement', locale));
    await checkChoiceTarget(agreement);
    await reviewRequest.click();
    await expect(page).toHaveURL(/step=3$/);
    await expect(
      page.getByRole('heading', { name: solarCopy('reviewTitle', locale) })
    ).toBeVisible();
    await expect(page.getByText(solarCopy('reviewNoContractInvoice', locale))).toBeVisible();
    const propertyReview = page.locator('[data-review-section=property-details]');
    const reviewedCompletionDate = propertyReview.locator('time[datetime="2020-01-01"]');
    await expect(reviewedCompletionDate).toBeVisible();
    await expect(reviewedCompletionDate).toHaveText(locale === 'fa' ? '۱۱ دی ۱۳۹۸' : '2020-01-01');
    await checkRoutePresentation(page, info, locale);
    const submit = page.getByRole('button', { name: solarCopy('submit', locale), exact: true });
    await expect(submit).toBeDisabled();
    await approveSolarRequestReview(page, locale);
    await page.clock.install();
    await submit.click();
    const main = page.getByRole('main');
    const retrySubmission = main.getByRole('button', {
      name: solarCopy('retrySubmission', locale),
    });
    const unconfirmed = main.getByRole('alert').filter({
      hasText: solarCopy('submissionUnconfirmed', locale),
    });
    try {
      await expect.poll(() => submissions.length).toBe(1);
      await page.clock.fastForward(15_100);
      await expect(unconfirmed).toBeVisible();
      await expect(retrySubmission).toBeFocused();
      await expect(submit).toBeDisabled();
      await expect(
        main.getByRole('button', { name: solarCopy('saveDraft', locale) })
      ).toBeDisabled();
      if (locale === 'fa' && process.env.BARGHSA_SCREENSHOT_DIR) {
        await retrySubmission.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `${process.env.BARGHSA_SCREENSHOT_DIR}/solar-request-recovery-${info.project.name}.png`,
        });
      }
      const history = main.getByRole('link', {
        name: solarCopy('checkRequests', locale),
      });
      await expect(history).toHaveAttribute('href', '/solar/requests');
      await history.click();
      const leave = page.getByRole('dialog');
      await expect(
        leave.getByRole('button', {
          name: wizardLeaveText('saveAndLeave', locale),
        })
      ).toBeDisabled();
      await leave
        .getByRole('button', {
          name: wizardLeaveText('stay', locale),
        })
        .click();
    } finally {
      releaseFirstSubmission();
    }
    await expect(unconfirmed).toBeVisible();
    expect(submissions).toHaveLength(1);
    await retrySubmission.press('Enter');
    await expect.poll(() => submissions.length).toBe(2);
    await expect(retrySubmission).toBeEnabled();
    await expect(unconfirmed).toBeVisible();
    await expect(submit).toBeDisabled();
    await retrySubmission.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/solar/requests/${requestId}$`));
    expect(submissions).toHaveLength(3);
    expect(submissionBodies).toEqual(Array(3).fill(submissionBodies[0]));
    expect(submissions[0]).toMatchObject({
      profileId,
      buildingType: 'building_apartment',
      propertyForm: 'villa',
      structuralFrame: 'steel',
      gridType: 'off_grid',
      agreementAccepted: true,
      submissionKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
      expectedReviewHash: 'a'.repeat(64),
    });
    expect(submissions[0]).not.toHaveProperty('billIdentifier');

    await expect(
      page.getByRole('heading', {
        name: solarCopy('details', locale),
        exact: true,
      })
    ).toBeVisible();
    await page.goto(`/solar/requests/${requestId}/shipment`);
    await expect(
      page.getByText(solarCopy('shipmentPageUnavailable', locale), { exact: true })
    ).toBeVisible();
    await page
      .getByRole('link', { name: solarCopy('backToSolarRequest', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}`);
    const documents = page.getByRole('region', { name: solarCopy('documentGuidance', locale) });
    await expect(documents).toHaveCount(0);
    const documentsEntry = page.getByRole('link', {
      name: solarCopy('workflowNextUpload', locale),
      exact: true,
    });
    await expect(documentsEntry).toHaveAttribute('href', `/solar/requests/${requestId}/documents`);
    await documentsEntry.click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}/documents`);
    await documents
      .getByRole('link', { name: documentCopy('upload', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}/documents/new`);
    const upload = page.getByRole('region', { name: solarCopy('siteDocumentNew', locale) });
    await expect(upload.getByLabel(documentCopy('file', locale), { exact: true })).toBeEnabled();
    await upload.getByLabel(documentCopy('file', locale), { exact: true }).setInputFiles({
      name: 'site-plan.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    });
    await upload.getByRole('button', { name: documentCopy('upload', locale), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: appCopy('team.confirm', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}/documents`);
    await expect(
      documents.getByRole('status').filter({ hasText: documentCopy('uploadComplete', locale) })
    ).toBeVisible();
    await documents.getByRole('link', { name: solarCopy('reviewDocumentSet', locale) }).click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}/documents/review`);
    await page.getByLabel(solarCopy('allUploaded', locale)).check();
    await page.getByRole('button', { name: solarCopy('sendReview', locale) }).click();
    await expect(
      page
        .getByRole('main')
        .last()
        .getByRole('status')
        .filter({ hasText: solarCopy('reviewSent', locale) })
    ).toBeVisible();

    isStaff = true;
    operatingContext = 'staff';
    await page.goto('/admin/solar-requests');
    await expect(
      page.getByRole('heading', { name: solarCopy('staffTitle', locale) })
    ).toBeVisible();
    await page.getByRole('link', { name: /site-plan\.pdf.*Buyer/ }).click();
    await page.getByRole('link', { name: solarCopy('approve', locale) }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/solar-requests/${requestId}/approve/`));
    const decisionForm = page.locator('main form');
    const reviewDecision = async (outcome: Parameters<typeof tSolarStaffRecord>[0]) => {
      await expect(
        decisionForm.getByText(tSolarStaffRecord('decisionOutcome', locale), { exact: true })
      ).toBeVisible();
      await expect(
        decisionForm.getByText(tSolarStaffRecord(outcome, locale), { exact: true })
      ).toBeVisible();
      await decisionForm
        .getByRole('button', { name: tSolarStaffRecord('reviewDecision', locale), exact: true })
        .click();
    };
    await expect(
      decisionForm.getByText(solarCopy('documentReview_pending', locale), { exact: true })
    ).toBeVisible();
    await reviewDecision('approveFileHelp');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: appCopy('team.confirm', locale) })
      .click();
    await expect.poll(() => staffDocumentStatus).toBe('approved');
    await page
      .getByRole('link', { name: tSolarStaffRecord('backToDocumentReview', locale) })
      .click();
    await page.getByRole('link', { name: solarCopy('advancePostal', locale) }).click();
    await expect(page).toHaveURL(`/admin/solar-requests/${requestId}/advance-postal`);
    await reviewDecision('advanceDocumentsHelp');
    await expect(
      page.getByRole('dialog').getByText(solarCopy('documentSetReviewTitle', locale))
    ).toBeVisible();
    await expect(page.getByRole('dialog').getByText('site-plan.pdf')).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: appCopy('team.confirm', locale) })
      .click();
    await expect.poll(() => requestStatus).toBe('waiting_for_postal_submission');

    operatingContext = 'customer';
    const shipmentDay = '2026-09-23';
    await setFixedCalendarTime(page, new Date('2026-09-25T12:00:00Z'));
    await page.goto(`/solar/requests/${requestId}/documents`);
    await expect(
      page.getByText(solarCopy('documentStageUnavailable', locale), { exact: true })
    ).toBeVisible();
    await expect(documents).toHaveCount(0);
    await page
      .getByRole('link', { name: solarCopy('backToSolarRequest', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}`);
    const postal = page.getByRole('region', { name: solarCopy('postalStage', locale) });
    await expect(postal).toHaveCount(0);
    const shipmentEntry = page.getByRole('link', { name: solarCopy('workflowNextPostal', locale) });
    await expect(shipmentEntry).toHaveAttribute('href', `/solar/requests/${requestId}/shipment`);
    await shipmentEntry.click();
    await expect(page).toHaveURL(`/solar/requests/${requestId}/shipment`);
    await expect(
      postal.getByText(locale === 'fa' ? 'اصل مدارک را پست کنید.' : 'Mail the originals.')
    ).toBeVisible();
    await postal.getByLabel(solarCopy('postalCourier', locale)).fill('Post office');
    await postal.getByLabel(solarCopy('postalTracking', locale)).fill('TRACK-123');
    await setSolarShipmentDate(
      page,
      postal.getByLabel(solarCopy('postalSendDate', locale), { exact: true }),
      locale,
      shipmentDay
    );
    await postal.getByRole('button', { name: solarCopy('postalSubmit', locale) }).click();
    await expect(
      postal.getByRole('status').filter({ hasText: solarCopy('postal_shipped', locale) })
    ).toBeVisible();
    expect(shipment).toMatchObject({
      courier: 'Post office',
      trackingNumber: 'TRACK-123',
      sendDate: shipmentDay,
    });

    operatingContext = 'staff';
    await page.goto('/admin/solar-postal');
    await expect(
      page.getByRole('heading', { name: solarCopy('postalStaffTitle', locale) })
    ).toBeVisible();
    await page
      .getByRole('link', { name: new RegExp(`Buyer.*${solarCopy('postal_shipped', locale)}`) })
      .click();
    await expect(page.getByText('TRACK-123')).toBeVisible();
    await page
      .getByRole('link', { name: solarCopy('postal_confirm-received', locale), exact: true })
      .click();
    await expect(decisionForm.getByText('TRACK-123', { exact: true })).toBeVisible();
    await expect(decisionForm.getByText('Post office', { exact: true })).toBeVisible();
    await reviewDecision('confirmReceiptHelp');
    await expect(
      page.getByRole('dialog').getByText(solarCopy('postalReviewTitle', locale))
    ).toBeVisible();
    await expect(page.getByRole('dialog').getByText('TRACK-123')).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: appCopy('team.confirm', locale) })
      .click();
    await expect.poll(() => requestStatus).toBe('postal_documents_received');

    operatingContext = 'customer';
    await page.goto(`/solar/requests/${requestId}`);
    await expect(
      page.getByText(solarCopy('status_postal_documents_received', locale)).first()
    ).toBeVisible();

    operatingContext = 'staff';
    await page.goto('/admin/solar-postal');
    await page
      .getByRole('link', { name: new RegExp(`Buyer.*${solarCopy('postal_received', locale)}`) })
      .click();
    const contractSource = page.getByLabel(solarCopy('solarContractSource', locale), {
      exact: true,
    });
    const confirm = page.getByRole('dialog').getByRole('button', {
      name: appCopy('team.confirm', locale),
      exact: true,
    });
    await expect(contractSource).toHaveCount(0);
    await page
      .getByRole('link', { name: solarCopy('solarStartFinalReview', locale), exact: true })
      .click();
    await reviewDecision('startFinalReviewHelp');
    await confirm.click();
    await page
      .getByRole('link', { name: tSolarStaffRecord('backToShipmentReview', locale), exact: true })
      .click();
    await expect(
      page.getByRole('link', { name: solarCopy('solarFinalApprove', locale), exact: true })
    ).toBeVisible();
    await expect(contractSource).toHaveCount(0);
    await page
      .getByRole('link', { name: solarCopy('solarFinalApprove', locale), exact: true })
      .click();
    await reviewDecision('finalApprovalHelp');
    await expect(page.getByRole('dialog')).toContainText('TRACK-123');
    await confirm.click();
    await page
      .getByRole('link', { name: tSolarStaffRecord('backToShipmentReview', locale), exact: true })
      .click();

    await page
      .getByRole('link', { name: solarCopy('solarCreateContract', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/admin/solar-requests/${requestId}/postal/create-contract`);
    await contractSource.click();
    await page.getByRole('option', { name: 'Solar construction template', exact: true }).click();
    await page
      .getByLabel(solarCopy('solarContractTitle', locale), { exact: true })
      .fill('Solar agreement');
    await page
      .getByRole('textbox', { name: solarCopy('solarContractText', locale), exact: true })
      .fill('Build the station.');
    await page
      .getByLabel(solarCopy('solarContractReason', locale), { exact: true })
      .fill('Initial draft');
    await page
      .getByLabel(contractText('statedContractValue', locale), { exact: true })
      .selectOption('fixed');
    await page
      .getByLabel(contractText('fixedContractAmount', locale), { exact: true })
      .fill('900000');
    await page
      .getByLabel(solarCopy('solarInvoiceDescription', locale), { exact: true })
      .fill('Deposit');
    await page.getByLabel(solarCopy('solarInvoicePrice', locale), { exact: true }).fill('100000');
    await page
      .context()
      .addCookies([
        { name: 'barghsa_csrf', value: 'solar-contract-csrf', url: new URL(page.url()).origin },
      ]);
    await page.getByTestId('solar-contract-form').locator('button[type=submit]').click();
    const review = page.getByRole('dialog').getByRole('region', {
      name: solarCopy('solarContractReviewTitle', locale),
      exact: true,
    });
    await expect(review).toContainText(new Intl.NumberFormat(locale).format(100000));
    expect(reviewedContract).toMatchObject({
      profileId,
      idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
      source: { kind: 'template', templateVersionId },
      invoiceLines: [{ unitPrice: '100000' }],
    });
    await expect(confirm).toBeDisabled();
    expect(issuedContract).toBeNull();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm.click();
    await expect(
      page
        .locator('section[aria-live="polite"] [data-sonner-toast][data-type="success"]')
        .getByText(solarCopy('status_contract_created', locale), { exact: true })
    ).toBeVisible();
    expect(issuedContract).not.toBeNull();
    operatingContext = 'customer';
    await page.goto(`/solar/requests/${requestId}`);
    await expect(
      page.getByText(solarCopy('status_contract_created', locale), { exact: true }).first()
    ).toBeVisible();
  });

for (const locale of ['en', 'fa'] as const)
  for (const existing of [false, true])
    for (const buildingType of ['non_household', 'building_apartment'] as const)
      test(`solar intake returns from address setup with its saved site details (${locale}, existing=${existing}, ${buildingType})`, async ({
        page,
      }) => {
        const retryAddressRead = existing && buildingType === 'non_household';
        const siteNotes = 'West side trees shade the site in the afternoon.';
        const apartments = buildingType === 'building_apartment' && existing;
        const propertyForm = apartments ? 'apartment' : 'villa';
        const areaDraft = '1250.5';
        const unitsDraft = '100000';
        if (retryAddressRead) await page.clock.install();
        await page.addInitScript(
          (language) => localStorage.setItem('barghsa.locale', language),
          locale
        );
        const siteAddress = {
          id: '99999999-9999-4999-8999-999999999999',
          profileId,
          provinceId: '33333333-3333-4333-8333-333333333333',
          cityId: '44444444-4444-4444-8444-444444444444',
          fullAddress: 'Solar Field Road',
          postalCode: '9876543210',
          mainAddress: !existing,
          createdAt: submittedAt,
          updatedAt: submittedAt,
        };
        const addresses: Array<typeof siteAddress> = existing
          ? [
              {
                ...siteAddress,
                id: '88888888-8888-4888-8888-888888888888',
                fullAddress: 'Original site',
                mainAddress: true,
              },
            ]
          : [];
        let draft: Record<string, unknown> | null = null;
        let submission: Record<string, unknown> | null = null;
        let addressReads = 0;

        await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
        await page.route('**/api/upload/policy/*', (route) =>
          route.fulfill({
            json: documentUploadPolicy(new URL(route.request().url()).pathname.split('/').at(-1)),
          })
        );
        await page.route('**/api/auth/user', (route) =>
          route.fulfill({ json: { isStaff: false, userId: 'buyer', requiresTosAcceptance: false } })
        );
        await page.route('**/api/profiles', (route) =>
          route.fulfill({
            json: {
              profiles: [
                {
                  id: profileId,
                  profileType: 'INDIVIDUAL',
                  title: 'Buyer',
                  isDefault: true,
                  status: 'ACTIVE',
                  firstName: 'Solar',
                  lastName: 'Buyer',
                  nationalId: '1234567890',
                },
              ],
              activeProfileId: profileId,
              hasDefault: true,
            },
          })
        );
        await page.route('**/api/user/settings/timezone', (route) =>
          route.fulfill({ json: { timezone: 'Asia/Tehran' } })
        );
        await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
          route.fulfill({ json: { profileId, canEdit: true } })
        );
        await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
          if (route.request().method() === 'POST') {
            addresses.push(siteAddress);
            return route.fulfill({ status: 201, json: siteAddress });
          }
          addressReads++;
          if (retryAddressRead) {
            if (addressReads === 1) return;
            if (addressReads === 2) return route.fulfill({ json: { addresses: [null] } });
          }
          return route.fulfill({ json: { addresses } });
        });
        await page.route('**/api/geography/provinces', (route) =>
          route.fulfill({
            json: [{ id: siteAddress.provinceId, nameFa: 'تهران', nameEn: 'Tehran' }],
          })
        );
        await page.route(`**/api/geography/provinces/${siteAddress.provinceId}/cities`, (route) =>
          route.fulfill({
            json: [
              {
                id: siteAddress.cityId,
                provinceId: siteAddress.provinceId,
                nameFa: 'تهران',
                nameEn: 'Tehran',
              },
            ],
          })
        );
        await page.route('**/api/solar/requests/draft?*', (route) => {
          if (route.request().method() === 'PUT') {
            draft = route.request().postDataJSON() as Record<string, unknown>;
            return route.fulfill({ json: { ...draft, updatedAt: submittedAt } });
          }
          return route.fulfill({
            json: {
              currentStep: draft?.currentStep ?? 1,
              data: draft?.data ?? null,
              updatedAt: draft ? submittedAt : null,
            },
          });
        });
        await page.route('**/api/solar/requests/review', (route) =>
          route.fulfill({
            status: 201,
            json: {
              hash: 'b'.repeat(64),
              data: {
                submission: route.request().postDataJSON(),
                siteAddress: siteAddress.fullAddress,
                siteAddressSnapshot: {
                  id: siteAddress.id,
                  province_id: siteAddress.provinceId,
                  city_id: siteAddress.cityId,
                  full_address: siteAddress.fullAddress,
                  postal_code: siteAddress.postalCode,
                },
                agreementVersion: 'solar-construction-request-v1',
                agreementText: 'شرایط ثبت قرارداد را می‌پذیرم.',
                createsContract: false,
                createsInvoice: false,
              },
            },
          })
        );
        await page.route('**/api/solar/requests', (route) => {
          submission = route.request().postDataJSON() as Record<string, unknown>;
          return route.fulfill({ status: 201, json: { requestId } });
        });

        await page.goto('/solar/requests/new');

        if (retryAddressRead) {
          await expect.poll(() => addressReads).toBe(1);
          await page.clock.fastForward(15_001);
          const error = page.getByRole('alert').filter({ hasText: tSolar('loadError', locale) });
          await expect(error).toBeVisible();
          await expect(page.getByLabel(tSolar('address', locale))).toHaveCount(0);
          expect(draft).toBeNull();
          expect(submission).toBeNull();
          const retry = error.getByRole('button', { name: tSolar('retry', locale) });
          await retry.click();
          await expect.poll(() => addressReads).toBe(2);
          await expect(error).toBeVisible();
          await expect(page.getByLabel(tSolar('address', locale))).toHaveCount(0);
          expect(draft).toBeNull();
          expect(submission).toBeNull();
          await retry.click();
          await expect(page.getByLabel(tSolar('address', locale))).toHaveValue(addresses[0]!.id);
          await expect(error).toHaveCount(0);
        }
        await page.locator(`input[value="${buildingType}"]`).check();
        if (buildingType === 'non_household') {
          await page.locator('#solar-area').fill(locale === 'fa' ? '۱٬۲۵۰٫۵' : '1,250.5');
          const notes = page.locator('#solar-site-description');
          await expect(notes).toBeHidden();
          await page.locator('details').filter({ has: notes }).locator('summary').click();
          const tooLong = 'a'.repeat(2000) + ' retained ending';
          await notes.fill(tooLong);
          await expect(notes).toHaveValue(tooLong);
          await expect(notes).toHaveAttribute('aria-invalid', 'true');
          if (retryAddressRead) {
            await page.clock.fastForward(1201);
            expect(draft).toBeNull();
          }
          await page
            .getByRole('button', { name: tSolar('saveDraft', locale), exact: true })
            .click();
          await expect(notes).toBeFocused();
          expect(draft).toBeNull();
          await notes.fill(siteNotes);
          await expect(notes).toHaveAccessibleDescription(
            new RegExp(solarIntakeText('descriptionExample', locale))
          );
          const format = new Intl.NumberFormat(locale);
          await expect(page.locator('#solar-site-description-count')).toHaveText(
            `${format.format(siteNotes.length)} / ${format.format(2000)}`
          );
        } else {
          await page
            .getByRole('radiogroup', { name: tSolar('propertyForm', locale), exact: true })
            .locator(`input[value="${propertyForm}"]`)
            .check();
          if (apartments)
            await page.locator('#solar-units').fill(locale === 'fa' ? '۱۰۰٬۰۰۰' : '100,000');
          await page
            .getByRole('button', {
              name: solarIntakeText('completionDateManual', locale),
              exact: true,
            })
            .click();
          const manualDate = page.locator('#solar-completion');
          await expect(manualDate).toBeFocused();
          await manualDate.fill('2020-01-01');
          await expect(manualDate).toHaveAccessibleDescription(
            new RegExp(solarIntakeText('completionDateFormat', locale))
          );
          const clearDate = page.getByRole('button', {
            name: solarIntakeText('completionDateClear', locale),
            exact: true,
          });
          await clearDate.press('Enter');
          await expect(manualDate).toBeFocused();
          await expect(manualDate).toHaveValue('');
          await expect(clearDate).toHaveCount(0);
          await manualDate.fill('2020-01-01');
        }
        await page.getByRole('link', { name: tSolar('addAddress', locale), exact: true }).click();
        await expect(page).toHaveURL(/\/settings\/addresses\/new\?/);
        expect(draft?.data).toMatchObject({
          buildingType,
          ...(buildingType === 'non_household'
            ? {
                usableAreaSqm: areaDraft,
                siteDescription: siteNotes,
                siteCategory: '',
                installationSurface: '',
                siteRelationship: '',
              }
            : {
                propertyForm,
                structuralFrame: '',
                buildingCompletionDate: '2020-01-01',
                ...(apartments ? { totalUnits: unitsDraft } : {}),
              }),
        });

        await selectAddressLocation(
          page,
          page.locator('#addresses-field-1'),
          locale === 'fa' ? 'تهران' : 'Tehran'
        );
        await selectAddressLocation(
          page,
          page.locator('#addresses-field-2'),
          locale === 'fa' ? 'تهران' : 'Tehran'
        );
        await page.locator('#addresses-field-3').fill(siteAddress.fullAddress);
        await page.locator('#addresses-field-4').fill(siteAddress.postalCode);
        await page
          .getByRole('button', { name: addressWorkspaceText('saveAndReturn', locale), exact: true })
          .click();
        await expect(page).toHaveURL(/\/solar\/requests\/new\?step=1$/);
        const next = page.getByRole('button', {
          name: t('electricity.order.next', locale),
          exact: true,
        });
        if (buildingType === 'non_household') {
          const area = page.getByLabel(solarIntakeText('areaLabel', locale), { exact: true });
          await expect(area).toHaveValue(areaDraft);
          await expect(area).toHaveAccessibleDescription(solarIntakeText('areaExample', locale));
          const notes = page.locator('#solar-site-description');
          const notesToggle = page.locator('details').filter({ has: notes }).locator('summary');
          await expect(notes).toBeHidden();
          await expect(notesToggle).toHaveAccessibleDescription(siteNotes);
          await notesToggle.press('Enter');
          await expect(notes).toHaveValue(siteNotes);
          await expect(notes).toHaveAccessibleName(tSolar('description', locale));
          for (const key of ['siteCategory', 'installationSurface', 'relationship'])
            await expect(
              page.getByRole('radiogroup', { name: tSolar(key, locale), exact: true })
            ).toHaveAttribute('aria-required', 'true');
          await expect(area).toHaveAttribute('aria-required', 'true');
          await expect(notes).not.toHaveAttribute('aria-required', 'true');
          for (const [key, value, message] of [
            ['siteCategory', 'industrial', 'chooseSiteCategory'],
            ['installationSurface', 'rooftop', 'chooseInstallationSurface'],
            ['relationship', 'tenant', 'chooseSiteRelationship'],
          ] as const) {
            const field = page.getByRole('radiogroup', { name: tSolar(key, locale), exact: true });
            await expect(field.locator('input:checked')).toHaveCount(0);
            await next.click();
            await expect(field.getByRole('radio').first()).toBeFocused();
            await expect(field).toHaveAttribute('aria-invalid', 'true');
            await expect(field.getByRole('alert')).toHaveText(solarIntakeText(message, locale));
            await field.locator(`input[value="${value}"]`).check();
          }
          await expect(next).toBeEnabled();
          await notes.evaluate((field) => field.removeAttribute('maxlength'));
          await notes.fill('x'.repeat(2001));
          await notesToggle.click();
          await next.click();
          await expect(notes).toBeFocused();
          await expect(notes).toHaveAttribute('aria-invalid', 'true');
          await expect(notes).toHaveAccessibleDescription(
            new RegExp(solarIntakeText('descriptionLimit', locale))
          );
          await notes.fill(siteNotes);
          await notesToggle.click();
          await expect(notes).toBeHidden();
        } else {
          await expect(page.locator('#solar-completion-hint time')).toHaveAttribute(
            'datetime',
            '2020-01-01'
          );
          const frame = page.getByRole('radiogroup', {
            name: tSolar('structuralFrame', locale),
            exact: true,
          });
          await expect(frame.locator('input:checked')).toHaveCount(0);
          await next.click();
          await expect(frame.getByRole('radio').first()).toBeFocused();
          await expect(frame).toHaveAttribute('aria-invalid', 'true');
          await frame.locator('input[value="steel"]').check();
          const completion = page.locator('#solar-completion');
          await page
            .getByRole('button', {
              name: solarIntakeText('completionDateClear', locale),
              exact: true,
            })
            .press('Enter');
          await expect(completion).toBeFocused();
          await expect(page.locator('#solar-completion-hint time')).toHaveCount(0);
          await next.click();
          await expect(completion).toBeFocused();
          await expect(completion).toHaveAttribute('aria-invalid', 'true');
          await page
            .getByRole('button', {
              name: solarIntakeText('completionDateManual', locale),
              exact: true,
            })
            .press('Enter');
          await completion.fill('2099-01-01');
          await expect(completion).toHaveAccessibleDescription(
            solarIntakeText('completionDateInvalid', locale)
          );
          await completion.fill('2020-01-01');
          await expect(completion).not.toHaveAttribute('aria-invalid', 'true');
          if (apartments) await expect(page.locator('#solar-units')).toHaveValue(unitsDraft);
        }
        await expect(page.getByLabel(tSolar('address', locale))).toHaveValue(siteAddress.id);
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        if (locale === 'fa')
          await expect(page.locator('main').last().locator('[dir=rtl]').first()).toBeVisible();
        if (locale === 'fa' && existing && process.env.BARGHSA_SCREENSHOT_DIR)
          await page
            .locator('[data-slot=card]')
            .filter({ has: page.getByLabel(tSolar('address', locale)) })
            .screenshot({
              path: `${process.env.BARGHSA_SCREENSHOT_DIR}/solar-address-restored-${test.info().project.name}.png`,
            });
        await next.click();
        await page.getByLabel(tSolar('offGrid', locale)).check();
        await page.getByLabel(tSolar('agreement', locale)).check();
        await page
          .getByRole('button', { name: tSolar('reviewTitle', locale), exact: true })
          .click();
        await expect(
          page.getByRole('heading', { name: tSolar('reviewTitle', locale) })
        ).toBeVisible();
        await expect(page.getByText(siteAddress.fullAddress)).toBeVisible();
        await expect(page.locator('[data-review-section=property]')).toContainText(
          siteAddress.postalCode
        );
        if (buildingType === 'non_household' || apartments) {
          const property = page.locator('[data-review-section=property-details]');
          const quantity = apartments ? 100000 : 1250.5;
          await expect(property).toContainText(new Intl.NumberFormat(locale).format(quantity));
          await expect(property).toContainText(solarIntakeText('plantType', locale));
        }
        const submit = page.getByRole('button', { name: tSolar('submit', locale), exact: true });
        await expect(submit).toBeDisabled();
        await approveSolarRequestReview(page, locale);
        await submit.click();
        await expect(page).toHaveURL(new RegExp(`/solar/requests/${requestId}$`));
        expect(submission).toMatchObject({
          buildingType,
          ...(buildingType === 'non_household'
            ? {
                usableAreaSqm: 1250.5,
                siteDescription: siteNotes,
                siteCategory: 'industrial',
                installationSurface: 'rooftop',
                siteRelationship: 'tenant',
              }
            : {
                propertyForm,
                structuralFrame: 'steel',
                buildingCompletionDate: '2020-01-01',
                ...(apartments ? { totalUnits: 100000 } : {}),
              }),
          siteAddressId: siteAddress.id,
          gridType: 'off_grid',
          expectedReviewHash: 'b'.repeat(64),
        });
      });

test('staff confirms the reviewed solar contract and exact initial invoice', async ({ page }) => {
  let reviewed: SolarCommand | null = null;
  let issued: Record<string, unknown> | null = null;
  const contractId = '66666666-6666-4666-8666-666666666666';
  const invoiceId = '77777777-7777-4777-8777-777777777777';
  const templateVersionId = '55555555-5555-4555-8555-555555555555';
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/upload/policy/*', (route) =>
    route.fulfill({
      json: documentUploadPolicy(new URL(route.request().url()).pathname.split('/').at(-1)),
    })
  );
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        operatingContext: 'staff',
        userId: 'reviewer',
        requiresTosAcceptance: false,
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  const postalRecord = {
    id: requestId,
    profile_id: profileId,
    profile_name: 'Buyer',
    request_status: 'approved',
    postal_status: 'received',
    courier: null,
    tracking_number: null,
    send_date: null,
    receipt_image_id: null,
    staff_notes: null,
    created_at: submittedAt,
  };
  await routePostalRecords(page, () => [postalRecord]);
  await page.route('**/api/admin/solar/postal-queue?*', (route) =>
    route.fulfill({ json: { requests: [postalRecord], nextBefore: null } })
  );
  await page.route('**/api/admin/solar/postal-guidance', (route) =>
    route.fulfill({
      json: {
        fa: 'راهنمای پستی',
        en: 'Postal guidance',
        destinationAddress: 'Office',
        contactDetails: '',
        originals: [],
      },
    })
  );
  await page.route(`**/api/admin/solar/requests/${requestId}/contract-options`, (route) =>
    route.fulfill({
      json: {
        templates: [{ version_id: templateVersionId, name: 'Solar agreement', version_number: 2 }],
        documents: [],
      },
    })
  );
  await page.route(`**/api/admin/solar/requests/${requestId}/create-contract/review`, (route) => {
    reviewed = route.request().postDataJSON() as SolarCommand;
    const review = solarContractReview(requestId, reviewed);
    review.data.source.label = 'Solar agreement';
    if (review.data.template) review.data.template.name = 'Solar agreement';
    review.data.source.versionNumber = 2;
    return route.fulfill({ json: { ...review, hash: 'c'.repeat(64) } });
  });
  await page.route(`**/api/admin/solar/requests/${requestId}/create-contract`, (route) => {
    issued = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({
      json: { status: 'contract_created', contractId, invoiceIds: [invoiceId] },
    });
  });

  await page.goto('/admin/solar-postal');

  await page.getByRole('link', { name: /Buyer/ }).click();
  await page.getByRole('link', { name: 'Create solar contract and invoice', exact: true }).click();
  await page.getByRole('combobox', { name: 'Contract source', exact: true }).click();
  await page.getByRole('option', { name: 'Solar agreement', exact: true }).click();
  await page.getByLabel('Contract title').fill('Solar agreement');
  await page
    .getByRole('textbox', { name: 'Contract terms', exact: true })
    .fill('Build the station.');
  await page.getByLabel('Draft description').fill('Initial draft');
  await page.getByLabel('Stated contract value').selectOption('fixed');
  await page.getByLabel('Fixed amount (IRR)').fill('900000');
  await page.getByLabel('Description').last().fill('Deposit');
  await page.getByLabel('Unit price (IRR)').fill('100000');
  await page.getByRole('button', { name: 'Review contract and invoice', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('region', { name: 'Review contract and initial invoice' })
  ).toContainText('IRR');
  await expect(dialog).toContainText('100,000');
  await expect(dialog).toContainText('7 days after issue');
  expect(reviewed).toMatchObject({ profileId, invoiceLines: [{ unitPrice: '100000' }] });
  const confirm = dialog.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeDisabled();
  expect(issued).toBeNull();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Solar contract created' })
  ).toBeVisible();
  expect(issued).toMatchObject({ ...reviewed, expectedReviewHash: 'c'.repeat(64) });
});

for (const locale of ['en', 'fa'] as const)
  test(`legacy solar history identifies an unrecorded installation address (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem('barghsa.locale', language),
      locale
    );
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'legacy-reader',
          isStaff: false,
          operatingContext: 'customer',
          requiresTosAcceptance: false,
          navigation: fullNavigation('customer', 'INDIVIDUAL'),
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [{ id: profileId, profileType: 'INDIVIDUAL', title: 'Legacy reader' }],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/profiles/verification-status', (route) =>
      route.fulfill({
        json: {
          activeProfileId: profileId,
          profileStatus: 'ACTIVE',
          verificationRequired: true,
          isVerified: true,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route(`**/api/solar/requests/${id}`, (route) =>
      route.fulfill({
        json: {
          request: {
            id,
            profile_id: profileId,
            status: 'cancelled',
            building_type: 'non_household',
            grid_type: 'off_grid',
            site_address: null,
            submission_review: null,
            agreement_version: 'legacy-v1',
            agreement_snapshot: 'Legacy terms',
            agreement_accepted_at: '2020-01-01T00:00:00Z',
            submitted_at: '2020-01-01T00:00:00Z',
          },
          history: [],
        },
      })
    );
    await page.route(`**/api/solar/requests/${id}/documents`, (route) =>
      route.fulfill({
        json: {
          guidance: { en: '', fa: '', suggestions: [] },
          requestedDocuments: [],
        },
      })
    );
    await page.route('**/api/documents?*', (route) =>
      route.fulfill({ json: { documents: [], nextBefore: null } })
    );
    await page.goto(`/solar/requests/${id}`);
    await expect(
      page.getByText(tSolar('addressNotRecorded', locale), { exact: true })
    ).toBeVisible();
    await expect(page.getByText('Legacy terms', { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  });

for (const locale of ['en', 'fa'] as const)
  test(`solar detail and guidance recover by keyboard without replaying submission (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    let detailReady = false,
      guidanceReady = false,
      reads = 0,
      documentReads = 0,
      writes = 0;
    let releaseGuidance!: () => void;
    const heldGuidance = new Promise<void>((resolve) => {
      releaseGuidance = resolve;
    });
    const direction = locale === 'fa' ? 'ltr' : 'rtl';
    const reference = 'SOLAR-EVIDENCE-'.repeat(12);
    const update =
      locale === 'fa' ? `Send the site plan. ${reference}` : `نقشه محل را بفرستید. ${reference}`;
    const requested =
      locale === 'fa' ? `Site ownership document ${reference}` : `مدرک مالکیت محل ${reference}`;
    let completion: 'stalled' | 'malformed' | 'rejected' | 'verified' = 'rejected';
    let requestStatus = 'submitted';
    const completionKeys: string[] = [];
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'solar-reader',
          isStaff: false,
          operatingContext: 'customer',
          requiresTosAcceptance: false,
          navigation: fullNavigation('customer', 'INDIVIDUAL'),
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [{ id: profileId, profileType: 'INDIVIDUAL', title: 'Solar reader' }],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/profiles/verification-status', (route) =>
      route.fulfill({
        json: {
          activeProfileId: profileId,
          profileStatus: 'ACTIVE',
          verificationRequired: true,
          isVerified: true,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/upload/policy/*', (route) =>
      route.fulfill({ json: documentUploadPolicy })
    );
    await page.route('**/api/documents?*', (route) =>
      route.fulfill({ json: { documents: [], nextBefore: null } })
    );
    await page.route(`**/api/solar/requests/${requestId}`, (route) => {
      reads++;
      return route.fulfill(
        detailReady
          ? {
              json: {
                request: {
                  id: requestId,
                  profile_id: profileId,
                  status: requestStatus,
                  status_reason: update,
                  building_type: 'building_apartment',
                  grid_type: 'off_grid',
                  site_address: 'Recovery site',
                  agreement_version: 'v1',
                  agreement_snapshot: 'Accepted solar terms',
                  agreement_accepted_at: submittedAt,
                  submitted_at: submittedAt,
                },
                history: [],
              },
            }
          : { status: 503, json: {} }
      );
    });
    await page.route(`**/api/solar/requests/${requestId}/documents`, async (route) => {
      documentReads++;
      if (!guidanceReady) return route.abort('failed');
      await heldGuidance;
      return route.fulfill({
        json: {
          guidance: {
            fa: 'مدارک محل را بارگذاری کنید',
            en: 'Upload site evidence',
            suggestions: [],
          },
          requestedDocuments: [{ id: documentId, description: requested }],
        },
      });
    });
    await page.route(`**/api/solar/requests/${requestId}/documents/complete`, (route) => {
      writes++;
      const input = route.request().postDataJSON();
      expect(input).toEqual({ allDocumentsUploaded: true, idempotencyKey: expect.any(String) });
      completionKeys.push(input.idempotencyKey);
      if (completion === 'stalled') return;
      if (completion === 'malformed')
        return route.fulfill({
          json: {
            status: 'documents_under_review',
            requestId,
            idempotencyKey: 'PRIVATE_WRONG_RECEIPT',
          },
        });
      if (completion === 'rejected')
        return route.fulfill({ status: 409, json: { message: 'PRIVATE_REJECTION' } });
      requestStatus = 'documents_under_review';
      return route.fulfill({
        json: { status: requestStatus, requestId, idempotencyKey: input.idempotencyKey },
      });
    });
    await page.goto(`/solar/requests/${requestId}/documents/review`);
    const main = page.getByRole('main').last();
    const retry = main.getByRole('button', { name: solarCopy('retry', locale), exact: true });
    const back = main.getByRole('link', {
      name: solarCopy('backToSolarDocuments', locale),
      exact: true,
    });
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      await expect(back).toBeVisible();
      const bounds = (await back.boundingBox())!;
      expect(bounds.width).toBeGreaterThanOrEqual(44);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
    const connectionNotice = page
      .locator('[data-sonner-toast][data-type="info"]')
      .filter({ hasText: loadingText('connectionRetry', locale) });
    await expect(retry).toBeVisible();
    expect(reads).toBe(1);
    expect(documentReads).toBe(0);
    detailReady = true;
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(main.getByText('Recovery site', { exact: true })).toBeVisible();
    await expect(retry).toBeVisible();
    expect(reads).toBe(2);
    expect(documentReads).toBe(1);
    await expect(connectionNotice).toHaveCount(0);
    await expect(
      main.getByRole('alert').filter({ hasText: solarCopy('documentReadError', locale) })
    ).toBeVisible();
    const checkbox = main.getByRole('checkbox', {
      name: solarCopy('allUploaded', locale),
      exact: true,
    });
    await expect(checkbox).toBeDisabled();
    const send = main.getByRole('button', { name: solarCopy('sendReview', locale), exact: true });
    await expect(send).toBeDisabled();
    guidanceReady = true;
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect(connectionNotice).toBeVisible();
    const documents = main.getByRole('region', { name: solarCopy('reviewDocumentSet', locale) });
    try {
      await expect(
        documents.getByText(solarCopy('loading', locale), { exact: true })
      ).toBeVisible();
      await expect(send).toBeDisabled();
      expect(writes).toBe(0);
    } finally {
      releaseGuidance();
    }
    await main.getByText(solarCopy('documentGuidance', locale), { exact: true }).click();
    await expect(
      main.getByText(locale === 'fa' ? 'مدارک محل را بارگذاری کنید' : 'Upload site evidence', {
        exact: true,
      })
    ).toBeVisible();
    await connectionNotice.getByRole('button').click();
    await checkChoiceTarget(checkbox);
    await expect(checkbox).toBeChecked();
    await expect(send).toBeEnabled();
    expect(reads).toBe(2);
    expect(documentReads).toBe(2);
    expect(writes).toBe(0);
    await expect(retry).toHaveCount(0);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    expect(reads).toBe(2);
    expect(documentReads).toBe(2);
    expect(writes).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);

    const original = page.viewportSize()!;
    try {
      await page.setViewportSize({ width: 320, height: original.height });
      for (const text of [update, requested]) {
        const content = main.getByText(text, { exact: true });
        await expect(content).toBeVisible();
        await expect(content).toHaveCSS('direction', direction);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
    } finally {
      await page.setViewportSize(original);
    }
    const sent = page
      .locator('[data-sonner-toast][data-type="success"]')
      .filter({ hasText: solarCopy('reviewSent', locale) });
    const errorToast = (key: string) =>
      page.locator('[data-sonner-toast][data-type="error"]').filter({
        hasText: solarCopy(key, locale),
      });
    await send.click();
    await expect(errorToast('documentError')).toBeVisible();
    await expect(errorToast('documentUnconfirmed')).toHaveCount(0);
    await expect(sent).toHaveCount(0);
    expect(writes).toBe(1);
    await expect(checkbox).toBeChecked();
    completion = 'stalled';
    await page.clock.install();
    await send.click();
    await expect.poll(() => writes).toBe(2);
    await expect(send).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(errorToast('documentUnconfirmed')).toBeVisible();
    await expect(sent).toHaveCount(0);
    expect(writes).toBe(2);
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeDisabled();
    await expect(send).toBeDisabled();
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    const retryCompletion = main.getByRole('button', {
      name: solarCopy('retryDocumentSubmission', locale),
      exact: true,
    });
    completion = 'malformed';
    await retryCompletion.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => writes).toBe(3);
    await expect(retryCompletion).toBeEnabled();
    await expect(errorToast('documentUnconfirmed')).toBeVisible();
    await expect(sent).toHaveCount(0);
    completion = 'verified';
    await retryCompletion.click();
    await expect(sent).toBeVisible();
    await expect(errorToast('documentError')).toHaveCount(0);
    await expect(
      main.getByRole('status').filter({ hasText: solarCopy('reviewSent', locale) })
    ).toBeVisible();
    await expect(checkbox).toHaveCount(0);
    await expect(send).toHaveCount(0);
    await expect(back).toBeEnabled();
    expect(writes).toBe(4);
    expect(completionKeys[0]).not.toBe(completionKeys[1]);
    expect(completionKeys.slice(1)).toEqual(Array(3).fill(completionKeys[1]));
    expect(reads).toBe(3);
    expect(documentReads).toBe(3);
    await expect(page.locator('[data-sonner-toaster]')).not.toContainText(/PRIVATE_/);
    await expect(connectionNotice).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath(`solar-document-review-${locale}.png`) });
  });
