import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { ConfirmationFields } from '@barghsa/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@barghsa/ui';
import { geographyText, type GeographyTextKey } from '@barghsa/i18n/geography';
import { useLocale } from '../hooks/useLocale.js';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import type { GeographyDraft } from '../lib/geography-form-values.js';
import {
  CatalogueFieldFeedback,
  CatalogueSaveButton,
  catalogueRootMessage,
} from '../components/CatalogueEditorFeedback.js';
import { recordEditorField, recordEditorGrid } from '../components/RecordEditorLayout.js';
import { GeographyDraftGuard } from '../components/GeographyDraftGuard.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from '../components/StickyRecordEditorActions.js';
import {
  deactivateProvince,
  deactivateCity,
  saveCity,
  GeographyRequestError,
  saveProvince,
  type Province,
} from '../lib/geography-api.js';

export type GeographyModal = {
  kind: 'add' | 'edit' | 'deactivate';
  province: Province | null;
  trigger: HTMLElement | null;
};

function failureKey(error: unknown): GeographyTextKey {
  return error instanceof GeographyRequestError ? error.code : 'requestFailed';
}
export function GeographyDialog({
  parentProvince,
  modal,
  onClose,
  onSaved,
  readReady = true,
  recovery,
  onDenied,
  standalone = false,
}: {
  readReady?: boolean;
  recovery?: React.ReactNode;
  onDenied?: () => void;
  parentProvince?: Province;
  standalone?: boolean;
  modal: GeographyModal;
  onClose: () => void;
  onSaved: (record: Province | null) => void;
}) {
  const locale = useLocale();
  const provinceId = parentProvince?.id;
  const t = (key: GeographyTextKey) =>
    geographyText(
      provinceId
        ? ((
            {
              add: 'addCity',
              editTitle: 'editCity',
              deactivateTitle: 'deactivateCity',
              formDescription: 'cityDescription',
              deactivateDescription: 'cityDeactivateDescription',
              conflict: 'cityConflict',
            } as Partial<Record<GeographyTextKey, GeographyTextKey>>
          )[key] ?? key)
        : key,
      locale
    );
  const firstField = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const native = useWizardForm<GeographyDraft>(
    async () =>
      (await import('../lib/geography-form-schemas.js')).geographySchema({
        nameFa: t('invalidFa'),
        nameEn: t('invalidEn'),
        status: t('invalidStatus'),
        nameLength: t('nameLength'),
      }),
    () => ({
      nameFa: modal.province?.nameFa ?? '',
      nameEn: modal.province?.nameEn ?? '',
      status: modal.province?.status ?? 'active',
    }),
    t('validationUnavailable')
  );
  const [nameFa, setNameFa] = native.field('nameFa');
  const [nameEn, setNameEn] = native.field('nameEn');
  const [status, setStatus] = native.field('status');
  const { register } = native.form;
  const statusBinding = native.bind('status');
  const statusRef = useCallback(
    (group: HTMLFieldSetElement | null) =>
      register('status').ref(
        group
          ? {
              name: 'status',
              focus: () => group.querySelector<HTMLInputElement>('input:checked')?.focus(),
            }
          : null
      ),
    [register]
  );
  const busy = native.pending;
  const fieldErrors = useActionFieldErrors(
    native.form,
    {
      nameFa: t('invalidFa'),
      nameEn: t('invalidEn'),
      ...(modal.kind === 'edit' ? { status: t('invalidStatus') } : {}),
    },
    t('requestFailed')
  );
  const invalidFocus = useRef<keyof GeographyDraft | null>(null);
  const [error, setError] = useState<GeographyTextKey | null>(null);
  const mounted = useRef(false),
    inFlight = useRef(false),
    completed = useRef(false);
  const latest = useRef({ readReady, modal, provinceId, locale, generation: 0 });
  if (
    latest.current.readReady !== readReady ||
    latest.current.modal !== modal ||
    latest.current.provinceId !== provinceId ||
    latest.current.locale !== locale
  )
    latest.current = {
      readReady,
      modal,
      provinceId,
      locale,
      generation: latest.current.generation + 1,
    };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current.generation += 1;
    };
  }, []);
  useEffect(() => {
    if (!busy && invalidFocus.current && mounted.current) {
      const field = invalidFocus.current;
      invalidFocus.current = null;
      native.form.setFocus(field);
    }
  }, [busy, native.errors, native.form]);
  const deactivating = modal.kind === 'deactivate';
  const availableForAddresses = status === 'active' && parentProvince?.status !== 'inactive';
  const availabilityHelp = availableForAddresses
    ? parentProvince
      ? 'cityAvailableAddressHelp'
      : 'provinceAvailableAddressHelp'
    : !parentProvince || parentProvince.status === 'inactive'
      ? 'inactiveProvinceAddressHelp'
      : 'inactiveAddressStatusHelp';
  const destructive =
    deactivating ||
    (modal.kind === 'edit' && modal.province?.status === 'active' && status === 'inactive');
  const gate = useRiskConfirmation(
    JSON.stringify([provinceId, modal.kind, modal.province?.id, destructive]),
    locale,
    'destructive'
  );
  const authorized = useRef(gate.allowed);
  authorized.current = gate.allowed;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if ((destructive && !authorized.current) || busy || inFlight.current || !readReady) return;
    inFlight.current = true;
    const generation = latest.current.generation;
    native.setValidationPending(true);
    native.form.clearErrors();
    setError(null);
    try {
      if (!deactivating) {
        const valid = await native.form.trigger();
        if (
          !mounted.current ||
          latest.current.generation !== generation ||
          !latest.current.readReady
        )
          return;
        if (!valid) {
          invalidFocus.current =
            (['nameFa', 'nameEn', 'status'] as const).find(
              (field) => native.form.getFieldState(field).invalid
            ) ?? null;
          return;
        }
      }
      if (destructive && !authorized.current) return;
      const draft = native.form.getValues();
      const values = {
        nameFa: draft.nameFa.trim(),
        nameEn: draft.nameEn.trim(),
        status: draft.status,
      };
      let saved: Province | null = null;
      if (deactivating && modal.province) {
        if (provinceId) await deactivateCity(provinceId, modal.province.id);
        else await deactivateProvince(modal.province.id);
      } else if (provinceId) saved = await saveCity(provinceId, modal.province, values);
      else saved = await saveProvince(modal.province, values);
      if (
        mounted.current &&
        latest.current.modal === modal &&
        latest.current.provinceId === provinceId
      ) {
        completed.current = true;
        onSaved(saved);
      }
    } catch (cause) {
      if (
        !mounted.current ||
        latest.current.modal !== modal ||
        latest.current.provinceId !== provinceId
      )
        return;
      if (cause instanceof GeographyRequestError && cause.code === 'denied') {
        onDenied?.();
        return;
      }
      if (!deactivating && cause instanceof GeographyRequestError && fieldErrors([...cause.fields]))
        return;
      setError(failureKey(cause));
    } finally {
      inFlight.current = false;
      if (mounted.current) native.setValidationPending(false);
    }
  }
  const title = t(deactivating ? 'deactivateTitle' : modal.kind === 'add' ? 'add' : 'editTitle');
  const description = deactivating
    ? t('deactivateDescription').replace(
        '{name}',
        (locale === 'fa' ? modal.province?.nameFa : modal.province?.nameEn) ?? ''
      )
    : t('formDescription');
  const nameFields = [
    {
      key: 'nameFa',
      lang: 'fa',
      direction: 'rtl',
      value: nameFa,
      setValue: setNameFa,
      example: provinceId ? 'کرج' : 'البرز',
      help: 'nameFaFormat',
      invalid: 'invalidFa',
    },
    {
      key: 'nameEn',
      lang: 'en',
      direction: 'ltr',
      value: nameEn,
      setValue: setNameEn,
      example: provinceId ? 'Karaj' : 'Alborz',
      help: 'nameEnFormat',
      invalid: 'invalidEn',
    },
  ] as const;
  const actions = (
    <>
      <Button
        ref={cancel}
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => {
          if (!inFlight.current) onClose();
        }}
      >
        {t('cancel')}
      </Button>
      {deactivating ? (
        <Button
          type="submit"
          variant="destructive"
          disabled={busy || !readReady || !gate.allowed}
          aria-busy={busy || undefined}
        >
          {busy && (
            <span
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
            />
          )}
          {t(busy ? 'deactivating' : 'deactivate')}
        </Button>
      ) : (
        <CatalogueSaveButton
          label={t(busy ? 'saving' : modal.kind === 'add' ? 'create' : 'save')}
          pending={busy}
          disabled={busy || !readReady || (destructive && !gate.allowed)}
        />
      )}
    </>
  );
  const form = (
    <form
      onSubmit={submit}
      noValidate
      aria-label={title}
      aria-busy={busy}
      className={standalone ? recordEditorFormSurface : 'space-y-4'}
      onFocus={standalone ? keepRecordFieldVisible : undefined}
    >
      <div className={standalone ? 'space-y-3 px-4 py-4 sm:px-6' : 'space-y-3'}>
        {parentProvince && !deactivating && (
          <div className="min-w-0 space-y-1 rounded-lg bg-muted/45 px-3 py-2">
            <dl className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                <dt className="text-muted-foreground">{t('province')}</dt>
                <dd className="min-w-0 font-medium wrap-anywhere">
                  <bdi>{locale === 'fa' ? parentProvince.nameFa : parentProvince.nameEn}</bdi>
                </dd>
              </div>
              <div>
                <dt className="sr-only">{t('status')}</dt>
                <dd>
                  <Badge variant="outline">{t(parentProvince.status)}</Badge>
                </dd>
              </div>
            </dl>
          </div>
        )}
        {standalone && (
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t(deactivating ? 'status' : 'names')}</h2>
            <p className="text-sm text-muted-foreground">
              {deactivating ? description : t('nameLength')}
            </p>
          </div>
        )}
        {error && (
          <Alert variant="destructive" role="alert" id="province-error">
            <AlertDescription>{t(error)}</AlertDescription>
          </Alert>
        )}
        {catalogueRootMessage(native.errors) && (
          <Alert variant="destructive">{catalogueRootMessage(native.errors)}</Alert>
        )}
        {!deactivating && (
          <fieldset disabled={busy} className="min-w-0 space-y-3 border-0 p-0">
            <legend className="sr-only">{t(modal.kind === 'add' ? 'add' : 'editTitle')}</legend>
            <div className={recordEditorGrid}>
              {nameFields.map(
                ({ key, lang, direction, value, setValue, example, help, invalid }) => {
                  const id = `province-name-${lang}`;
                  const field = native.bind(key);
                  return (
                    <div key={key} className={recordEditorField}>
                      <Label htmlFor={id}>{t(key)}</Label>
                      <Input
                        {...field}
                        id={id}
                        ref={(node) => {
                          if (key === 'nameFa') firstField.current = node;
                          field.ref(node);
                        }}
                        dir={direction}
                        lang={lang}
                        value={value}
                        onChange={(event) => {
                          if (!inFlight.current) setValue(event.target.value);
                        }}
                        maxLength={100}
                        required
                        aria-required="true"
                        aria-describedby={native.errorId(key)}
                      />
                      <CatalogueFieldFeedback
                        id={native.errorId(key)}
                        error={native.errors[key]}
                        message={t(invalid)}
                        hint={
                          <>
                            {t(help)}{' '}
                            <bdi dir={direction} lang={lang}>
                              {example}
                            </bdi>
                          </>
                        }
                        compact
                      />
                    </div>
                  );
                }
              )}
            </div>
            {modal.kind === 'edit' && (
              <div className="border-t pt-3">
                <fieldset
                  ref={statusRef}
                  role="radiogroup"
                  aria-labelledby="province-status-label"
                  aria-invalid={statusBinding['aria-invalid']}
                  className="min-w-0 space-y-2 border-0 p-0"
                >
                  <legend id="province-status-label" className="mb-2 text-sm font-semibold">
                    {t('status')}
                  </legend>
                  <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                    {(['active', 'inactive'] as const).map((value) => {
                      const id = `province-status-${value}`;
                      return (
                        <label
                          key={value}
                          className="flex min-h-11 min-w-0 cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 has-checked:border-primary/35 has-checked:bg-primary/5"
                        >
                          <input
                            id={id}
                            type="radio"
                            name={statusBinding.name}
                            value={value}
                            className="mt-0.5 size-4 shrink-0 accent-primary"
                            checked={status === value}
                            aria-labelledby={`${id}-label`}
                            aria-describedby={
                              native.errors.status ? native.errorId('status') : `${id}-help`
                            }
                            onBlur={statusBinding.onBlur}
                            onChange={() => {
                              if (!inFlight.current) setStatus(value);
                            }}
                          />
                          <span className="min-w-0">
                            <span id={`${id}-label`} className="block text-sm font-medium">
                              {t(value)}
                            </span>
                            <span
                              id={`${id}-help`}
                              className="mt-0.5 block text-xs text-muted-foreground"
                            >
                              {t(
                                value === 'active'
                                  ? 'addressStatusHelp'
                                  : 'inactiveAddressStatusHelp'
                              )}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {native.errors.status && (
                    <CatalogueFieldFeedback
                      id={native.errorId('status')}
                      error={native.errors.status}
                      message={t('invalidStatus')}
                      compact
                    />
                  )}
                </fieldset>
              </div>
            )}
          </fieldset>
        )}
        {!deactivating && (
          <section
            aria-label={t('addressAvailability')}
            className="min-w-0 space-y-1 rounded-lg bg-muted/45 px-3 py-2"
          >
            <div aria-live="polite" aria-atomic="true" className="space-y-1">
              <dl className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <dt className="font-medium">{t('addressAvailability')}</dt>
                <dd>
                  <Badge variant={availableForAddresses ? 'outline' : 'secondary'}>
                    {t(availableForAddresses ? 'addressAvailable' : 'addressUnavailable')}
                  </Badge>
                </dd>
              </dl>
              <p className="text-xs text-muted-foreground">{t(availabilityHelp)}</p>
            </div>
            {modal.kind === 'add' && (
              <p className="text-xs text-muted-foreground">{t('createActiveStatus')}</p>
            )}
          </section>
        )}
        {!standalone && recovery}
        {destructive && <ConfirmationFields gate={gate} disabled={busy} />}
      </div>
      {standalone ? (
        <StickyRecordEditorActions secondary={recovery}>{actions}</StickyRecordEditorActions>
      ) : (
        <DialogFooter>{actions}</DialogFooter>
      )}
    </form>
  );
  if (standalone)
    return (
      <>
        <GeographyDraftGuard
          dirty={native.form.formState.isDirty}
          locale={locale}
          inFlight={inFlight}
          completed={completed}
        />
        {form}
      </>
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
        initialFocus={deactivating ? cancel : firstField}
        finalFocus={() => modal.trigger}
        dir={locale === 'fa' ? 'rtl' : 'ltr'}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {form}
      </DialogContent>
    </Dialog>
  );
}
