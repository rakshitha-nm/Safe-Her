import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { CaretakersCard } from '@/components/CaretakersCard';
import { ContactCard } from '@/components/ContactCard';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { alertableContacts } from '@/features/contacts/contactsService';
import { useTheme } from '@/hooks/useTheme';
import { useContactsStore } from '@/store/contactsStore';
import { MIN_TOUCH_TARGET, radius, spacing, typography } from '@/theme/tokens';

export default function ContactsScreen() {
  const c = useTheme();
  const contacts = useContactsStore((s) => s.contacts);
  const loading = useContactsStore((s) => s.loading);
  const error = useContactsStore((s) => s.error);
  const alerting = alertableContacts(contacts).length;

  return (
    <Screen scroll>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: c.ink }]}>Trusted contacts</Text>
          <Text style={[styles.subtitle, { color: c.inkMuted }]}>
            {contacts.length === 0
              ? 'Nobody will be alerted yet.'
              : `${alerting} of ${contacts.length} will be alerted in an emergency.`}
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/contact/new')}
          accessibilityRole="button"
          accessibilityLabel="Add contact"
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="add" size={24} color={c.accentInk} />
        </Pressable>
      </View>

      <View style={styles.body}>
        {error ? <Banner tone="error" message={error} /> : null}

        {contacts.length === 0 && alerting === 0 && !loading && !error ? (
          <Banner
            tone="warning"
            message="Add at least one contact. Without one, an emergency alert has nobody to reach."
          />
        ) : null}

        {loading ? (
          <ActivityIndicator style={styles.loader} color={c.accent} />
        ) : contacts.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="No contacts yet"
            message="Add the people who should be told when you trigger an emergency."
          />
        ) : (
          <View style={styles.list}>
            {contacts.map((contact) => (
              <ContactCard
                key={contact.id}
                contact={contact}
                onPress={() => router.push(`/contact/${contact.id}`)}
              />
            ))}
          </View>
        )}

        <CaretakersCard />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  headerText: { flex: 1, gap: spacing.xs },
  title: { fontSize: typography.title.fontSize, fontWeight: '700' },
  subtitle: { fontSize: typography.caption.fontSize },
  addButton: {
    alignItems: 'center',
    borderRadius: radius.md,
    height: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    width: MIN_TOUCH_TARGET,
  },
  body: { gap: spacing.lg },
  list: { gap: spacing.sm },
  loader: { paddingVertical: spacing.xxxl },
});
