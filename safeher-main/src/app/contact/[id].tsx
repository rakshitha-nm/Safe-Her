import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { Toggle } from '@/components/Toggle';
import {
  createContact,
  deleteContact,
  updateContact,
} from '@/features/contacts/contactsService';
import { describeAuthError } from '@/features/auth/errors';
import { useTheme } from '@/hooks/useTheme';
import { useAuthStore } from '@/store/authStore';
import { useContactsStore } from '@/store/contactsStore';
import { RELATIONSHIP_SUGGESTIONS, type ContactDraft } from '@/types/contact';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';
import {
  isValid,
  PHONE_COUNTRY_CODE,
  PHONE_NATIONAL_LENGTH,
  toNationalPhoneDigits,
  validateName,
  validateOptionalEmail,
  validatePhone,
  validateRelationship,
} from '@/utils/validation';

type FieldErrors = Record<'name' | 'phone' | 'email' | 'relationship', string | null>;
const NO_ERRORS: FieldErrors = { name: null, phone: null, email: null, relationship: null };

export default function ContactFormScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';

  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const existing = useContactsStore((s) => s.contacts.find((contact) => contact.id === id));

  const initial = useMemo<ContactDraft>(
    () => ({
      name: existing?.name ?? '',
      // Stored in +91 form; the field edits the national digits only.
      phone: toNationalPhoneDigits(existing?.phone ?? ''),
      email: existing?.email ?? '',
      relationship: existing?.relationship ?? '',
      isEmergencyContact: existing?.isEmergencyContact ?? true,
    }),
    [existing]
  );

  const [draft, setDraft] = useState<ContactDraft>(initial);
  const [errors, setErrors] = useState<FieldErrors>(NO_ERRORS);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof ContactDraft>(key: K, value: ContactDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function onSave() {
    if (!uid) return;
    const next: FieldErrors = {
      name: validateName(draft.name),
      phone: validatePhone(draft.phone),
      email: validateOptionalEmail(draft.email ?? ''),
      relationship: validateRelationship(draft.relationship),
    };
    setErrors(next);
    setFormError(null);
    if (!isValid(next)) return;

    setBusy(true);
    try {
      if (isNew) await createContact(uid, draft);
      else await updateContact(uid, id, draft);
      router.back();
    } catch (error) {
      setFormError(describeAuthError(error));
      setBusy(false);
    }
  }

  function onDelete() {
    if (!uid || isNew) return;
    Alert.alert('Remove contact?', `${draft.name} will no longer be alerted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await deleteContact(uid, id);
            router.back();
          } catch (error) {
            setFormError(describeAuthError(error));
            setBusy(false);
          }
        },
      },
    ]);
  }

  // Editing a contact that no longer exists — it was deleted on another device.
  if (!isNew && !existing) {
    return (
      <Screen>
        <View style={styles.gap}>
          <Banner tone="warning" message="This contact no longer exists." />
          <Button label="Go back" variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll keyboardAware>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.ink }]}>
          {isNew ? 'Add contact' : 'Edit contact'}
        </Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={[styles.cancel, { color: c.accent }]}>Cancel</Text>
        </Pressable>
      </View>

      <View style={styles.form}>
        {formError ? <Banner tone="error" message={formError} /> : null}

        <TextField
          label="Name"
          value={draft.name}
          onChangeText={(v) => set('name', v)}
          error={errors.name}
          placeholder="Their name"
          autoCapitalize="words"
        />
        <TextField
          label="Mobile number"
          value={draft.phone}
          onChangeText={(v) => set('phone', toNationalPhoneDigits(v))}
          error={errors.phone}
          placeholder="9876543210"
          keyboardType="number-pad"
          prefix={PHONE_COUNTRY_CODE}
          maxLength={PHONE_NATIONAL_LENGTH}
        />
        <TextField
          label="Email (optional)"
          value={draft.email ?? ''}
          onChangeText={(v) => set('email', v)}
          error={errors.email}
          placeholder="them@example.com"
          keyboardType="email-address"
        />

        <View style={styles.gapSm}>
          <TextField
            label="Relationship"
            value={draft.relationship}
            onChangeText={(v) => set('relationship', v)}
            error={errors.relationship}
            placeholder="Parent, friend, ..."
            autoCapitalize="words"
          />
          <View style={styles.chips}>
            {RELATIONSHIP_SUGGESTIONS.map((suggestion) => (
              <Pressable
                key={suggestion}
                onPress={() => set('relationship', suggestion)}
                accessibilityRole="button"
                accessibilityLabel={`Set relationship to ${suggestion}`}
                style={[styles.chip, { backgroundColor: c.surfaceAlt, borderColor: c.line }]}
              >
                <Text style={[styles.chipText, { color: c.inkMuted }]}>{suggestion}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={[styles.toggleWrap, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Toggle
            label="Alert during an emergency"
            description="Turn this off to keep the contact without alerting them."
            value={draft.isEmergencyContact}
            onValueChange={(v) => set('isEmergencyContact', v)}
          />
        </View>

        <Button label={isNew ? 'Add contact' : 'Save changes'} onPress={onSave} loading={busy} />

        {!isNew ? (
          <Button label="Remove contact" variant="danger" onPress={onDelete} disabled={busy} />
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: spacing.xl,
  },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  cancel: { fontSize: typography.body.fontSize, fontWeight: '600' },
  form: { gap: spacing.lg },
  gap: { gap: spacing.lg },
  gapSm: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
  },
  chipText: { fontSize: typography.caption.fontSize },
  toggleWrap: { borderRadius: radius.md, borderWidth: 1, padding: spacing.lg },
});
