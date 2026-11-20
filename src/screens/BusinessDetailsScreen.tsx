import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  ConfirmDialog,
  Content,
  Footer,
  FORM_KEYBOARD_BEHAVIOR,
  Input,
  ListState,
  Screen,
  Select,
} from '@components/index';
import { useApi } from '@hooks/useApi';
import { authService } from '@services/auth.service';
import {
  companyBody,
  companyFormFrom,
  companyProblem,
  type CompanyForm,
} from '@utils/companyProfile';
import { stateOptions } from '@utils/companyState';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * Screen 26 — Business Details.
 *
 *   business mark · BUSINESS INFO · TAX · REGISTERED ADDRESS · CONTACT ·
 *   gold Save Changes footer
 *
 * The same seven fields the web panel's Company Profile edits, stored in the
 * same place (`PUT /settings/company`). The mock also asked for a business
 * type, a year established, a PAN, a CIN, a PIN code and a logo upload; the
 * server keeps none of them, so each was typed, "saved" and silently thrown
 * away. They are gone rather than kept as decoration — a field that loses what
 * you put in it is worse than no field.
 */
export const BusinessDetailsScreen: React.FC = () => {
  const navigation = useNavigation();

  /*
   * The signed-in business's real profile, not the mock's.
   *
   * `GET /owner/profile` returns the account and a nested `company` object;
   * the form is filled from it once it loads, and only once — a background
   * refetch must not undo what is being typed.
   */
  const profile = useApi(() => authService.getProfile(), [], { cacheKey: 'profile' });

  const [form, setForm] = useState<CompanyForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile.data && form === null) {
      setForm(
        companyFormFrom(profile.data as Parameters<typeof companyFormFrom>[0]),
      );
    }
  }, [profile.data, form]);

  const set = useCallback(
    (field: keyof CompanyForm) => (value: string) =>
      setForm(current => (current ? { ...current, [field]: value } : current)),
    [],
  );

  /*
   * The state list is the web panel's, by full name — and the stored state
   * is offered even when it is not on that list, so opening and saving this
   * form can never swap it for the first state on the list.
   */
  const states = useMemo(() => stateOptions(form?.state ?? ''), [form?.state]);

  /*
   * Saves the company profile to `PUT /settings/company` — the same place
   * `GET /owner/profile` reads it from and the web panel saves it to — after
   * the panel's own checks, so the phone cannot store what the panel refuses.
   */
  const save = useCallback(async () => {
    if (!form) {
      return;
    }
    const problem = companyProblem(form);
    if (problem) {
      setErrorMsg(problem);
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await authService.updateCompany(companyBody(form));
      navigation.goBack();
    } catch (failure) {
      setErrorMsg(
        failure instanceof Error
          ? failure.message
          : 'Could not save your business details. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [form, navigation]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Business Details"
        subtitle="Company & GSTIN info"
        showBack
        onBackPress={navigation.goBack}
      />

      {/*
        Content and footer rise together with the keyboard, as on Change
        password — the CONTACT fields are the last on the page and the
        keyboard covered them and Save. Both platforms: see
        `FORM_KEYBOARD_BEHAVIOR`.
      */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={FORM_KEYBOARD_BEHAVIOR}
      >
        <Content>
          {/* The business mark — what the invoices and trip PDFs carry. */}
          <Card padding={14} style={styles.logoCard}>
            <LinearGradient
              colors={gradients.navyHero as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.logoTile}
            >
              <Image
                source={require('@assets/images/logo.png')}
                style={styles.logo}
                resizeMode="contain"
                accessibilityLabel="SMT"
              />
            </LinearGradient>

            <View style={styles.logoBody}>
              <Text style={styles.logoTitle} numberOfLines={1}>
                {form?.name || 'Your company'}
              </Text>
              <Text style={styles.logoMeta}>
                Printed on invoices and trip papers
              </Text>
            </View>
          </Card>

          {/*
            A profile that never arrived, said so with a retry.

            The form is filled from it, so without this a failed request left
            every field greyed out and Save disabled for good, with nothing on
            screen to say why or to try again.
          */}
          <ListState
            error={form ? null : profile.error}
            what="business details"
            onRetry={profile.refetch}
          />

          {/* BUSINESS INFO */}
          <Text style={styles.section}>BUSINESS INFO</Text>
          <Card padding={12}>
            <Input
              label="Company Name"
              required
              value={form?.name ?? ''}
              onChangeText={set('name')}
              marginBottom={0}
              editable={form !== null}
            />
          </Card>

          {/* TAX */}
          <Text style={[styles.section, styles.sectionGap]}>TAX</Text>
          <Card padding={12}>
            <Input
              label="GSTIN"
              value={form?.gstin ?? ''}
              onChangeText={text => set('gstin')(text.toUpperCase())}
              autoCapitalize="characters"
              maxLength={15}
              placeholder="15-character GSTIN, or blank"
              marginBottom={0}
              inputStyle={styles.gstin}
              editable={form !== null}
            />
          </Card>

          {/* REGISTERED ADDRESS */}
          <Text style={[styles.section, styles.sectionGap]}>
            REGISTERED ADDRESS
          </Text>
          <Card padding={12}>
            <Input
              value={form?.address ?? ''}
              onChangeText={set('address')}
              multiline
              numberOfLines={3}
              minHeight={56}
              marginBottom={10}
              editable={form !== null}
            />

            <Input
              label="City"
              value={form?.city ?? ''}
              onChangeText={set('city')}
              marginBottom={10}
              editable={form !== null}
            />

            <Select
              label="State"
              options={states}
              value={form?.state ?? ''}
              placeholder="Select a state"
              onChange={set('state')}
              marginBottom={0}
            />
          </Card>

          {/* CONTACT */}
          <Text style={[styles.section, styles.sectionGap]}>CONTACT</Text>
          <Card padding={12} marginBottom={0}>
            <Input
              label="Contact Number"
              value={form?.mobile ?? ''}
              onChangeText={set('mobile')}
              keyboardType="phone-pad"
              marginBottom={10}
              editable={form !== null}
            />
            <Input
              label="Operations Email"
              required
              value={form?.email ?? ''}
              onChangeText={set('email')}
              keyboardType="email-address"
              autoCapitalize="none"
              marginBottom={0}
              editable={form !== null}
            />
          </Card>
        </Content>

        <Footer>
          <Button
            label={saving ? 'Saving…' : 'Save Changes'}
            variant="gold"
            icon="check"
            padding={12}
            fontSize={13}
            loading={saving}
            disabled={saving || form === null}
            onPress={save}
          />
        </Footer>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={errorMsg !== null}
        tone="danger"
        icon="alert-circle"
        title="Could not save"
        message={errorMsg ?? ''}
        confirmLabel="Close"
        onConfirm={() => setErrorMsg(null)}
        onCancel={() => setErrorMsg(null)}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  logoCard: { flexDirection: 'row', alignItems: 'center' },
  logoTile: {
    width: s(60),
    height: s(60),
    borderRadius: radius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: s(44), height: s(30) },
  logoBody: { flex: 1, minWidth: 0, marginLeft: s(14) },
  logoTitle: font(12, '800', { color: palette.navy }),
  logoMeta: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(2),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  gstin: { letterSpacing: s(0.5) },
});
