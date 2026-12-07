import React, { useState, useEffect } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  Modal,
  Switch,
} from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useAuth } from '../../context/AuthContext'
import { useTheme } from '../../theme'
import { fontFamily, radius, iconSize, spacing } from '../../tokens'
import { useThemeMode } from '../../context/ThemeContext'
import '../../utils/calendarLocales'
import LazyCalendar from '../../components/LazyCalendar'
import {
  authenticatedPatch,
  authenticatedGet,
  exportByDate,
  watchExport,
} from '../../api/client'
import { useToast } from '../../context/ToastContext'
import { getDeviceUsage, clearDeviceCache } from '../../api/offline'
import { promptBiometrics } from '../../services/biometrics'
import {
  isAutoSyncEnabled,
  setAutoSyncEnabled,
  cancelAutoSync,
  clearLastSyncTime,
  runAutoSync,
  getLastSyncTimeFormatted,
} from '../../api/autoSync'

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  const val = bytes / Math.pow(1024, i)
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} MB`
}

export default function ProfileScreen() {
  const navigation =
    useNavigation<
      NativeStackNavigationProp<{ Duplicates: undefined; Trash: undefined }>
    >()
  const {
    user,
    logout,
    biometricAvailable,
    biometricEnabled,
    biometricLabel,
    enableBiometric,
    disableBiometric,
  } = useAuth()
  const { colors } = useTheme()
  const { themeMode, setThemeMode } = useThemeMode()
  const [name, setName] = useState(user?.name || '')
  const [email, setEmail] = useState(user?.email || '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [stats, setStats] = useState<{
    photoCount: number
    albumCount: number
    favoriteCount: number
    totalSize: number
    faceCount: number
    peopleCount: number
  } | null>(null)
  const [showDatePicker, setShowDatePicker] = useState(false)

  const [dateFrom, setDateFrom] = useState<string | null>(null)
  const [dateTo, setDateTo] = useState<string | null>(null)
  const [selectingEnd, setSelectingEnd] = useState(false)
  const { showToast } = useToast()
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [lastSyncLabel, setLastSyncLabel] = useState<string | null>(null)

  const [usage, setUsage] = useState<{ cache: number; offline: number } | null>(
    null,
  )

  useEffect(() => {
    setAutoSyncEnabledState(isAutoSyncEnabled())
    setLastSyncLabel(getLastSyncTimeFormatted())
  }, [])

  useEffect(() => {
    if (user?.id) getDeviceUsage(user.id).then(setUsage).catch(() => {})
  }, [user?.id])

  const handleClearCache = async () => {
    if (!(await clearDeviceCache())) {
      showToast({ message: 'Espera a que termine la subida', type: 'info' })
      return
    }
    if (user?.id) setUsage(await getDeviceUsage(user.id))
    showToast({ message: 'Caché limpiada', type: 'success' })
  }

  const handleAutoSyncToggle = (value: boolean) => {
    setAutoSyncEnabled(value)
    setAutoSyncEnabledState(value)
  }

  const handleCancelSync = () => {
    cancelAutoSync()
  }

  const handleSyncNow = async (full = false) => {
    setSyncing(true)
    try {
      if (full) {
        clearLastSyncTime()
        setLastSyncLabel(null)
      }
      const count: number = await runAutoSync(true)
      setLastSyncLabel(getLastSyncTimeFormatted())
      if (count === -2) {
        showToast({ message: 'Sincronización cancelada', type: 'info' })
      } else if (count === -1) {
        Alert.alert(
          'Sin permiso',
          'Otorga permiso de galería en Ajustes del sistema.',
        )
      } else if (count === 0) {
        showToast({ message: 'No hay fotos nuevas', type: 'info' })
      } else {
        showToast({
          message: `${count} foto(s) en cola de subida`,
          type: 'success',
        })
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[AutoSync] sync error:', msg)
      Alert.alert('Error al sincronizar', msg)
    } finally {
      setSyncing(false)
    }
  }

  useEffect(() => {
    authenticatedGet<{
      photoCount: number
      albumCount: number
      favoriteCount: number
      totalSize: number
      faceCount: number
      peopleCount: number
    }>('photos/stats')
      .then(setStats)
      .catch(() => {})
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      const body: Record<string, string> = {}
      if (name) body.name = name
      if (email) body.email = email
      if (newPassword) {
        body.currentPassword = currentPassword
        body.newPassword = newPassword
      }
      await authenticatedPatch('auth/profile', body)
      showToast({
        message: 'Perfil actualizado. Se aplica al volver a iniciar sesión',
        type: 'success',
      })
      setCurrentPassword('')
      setNewPassword('')
    } catch (e: any) {
      Alert.alert('Error', e.message)
    } finally {
      setSaving(false)
    }
  }

  const nextMode =
    themeMode === 'light' ? 'dark' : themeMode === 'dark' ? 'system' : 'light'
  const modeLabels: Record<string, string> = {
    light: 'Claro',
    dark: 'Oscuro',
    system: 'Sistema',
  }
  const modeIcons: Record<string, string> = {
    light: 'white-balance-sunny',
    dark: 'weather-night',
    system: 'brightness-auto',
  }

  return (
    <View style={styles.flex1}>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
      >
        {stats && (
          <View style={[styles.statsCard, { backgroundColor: colors.cardBg }]}>
            <View style={styles.statItem}>
              <Icon name="image-multiple-outline" size={iconSize.md} color={colors.primary} />
              <Text style={[styles.statNumber, { color: colors.text }]}>
                {stats.photoCount}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Fotos
              </Text>
            </View>
            <View
              style={[
                styles.statDivider,
                { backgroundColor: colors.borderLight },
              ]}
            />
            <View style={styles.statItem}>
              <Icon name="image-multiple-outline" size={iconSize.md} color={colors.primary} />
              <Text style={[styles.statNumber, { color: colors.text }]}>
                {stats.albumCount}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Álbumes
              </Text>
            </View>
            <View
              style={[
                styles.statDivider,
                { backgroundColor: colors.borderLight },
              ]}
            />
            <View style={styles.statItem}>
              <Icon name="heart" size={iconSize.md} color={colors.favorite} />
              <Text style={[styles.statNumber, { color: colors.text }]}>
                {stats.favoriteCount}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Favoritos
              </Text>
            </View>
            <View
              style={[
                styles.statDivider,
                { backgroundColor: colors.borderLight },
              ]}
            />
            <View style={styles.statItem}>
              <Icon name="database" size={iconSize.md} color={colors.primary} />
              <Text
                style={[
                  styles.statNumber,
                  styles.statNumberLarge,
                  { color: colors.text },
                ]}
              >
                {formatBytes(stats.totalSize)}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Almacenamiento
              </Text>
            </View>
          </View>
        )}
        {stats && (stats.faceCount > 0 || stats.peopleCount > 0) && (
          <View style={[styles.statsCard, { backgroundColor: colors.cardBg, marginTop: spacing.xs }]}>
            <View style={styles.statItem}>
              <Icon name="face-recognition" size={iconSize.md} color={colors.accent} />
              <Text style={[styles.statNumber, { color: colors.text }]}>
                {stats.faceCount}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Rostros
              </Text>
            </View>
            <View
              style={[
                styles.statDivider,
                { backgroundColor: colors.borderLight },
              ]}
            />
            <View style={styles.statItem}>
              <Icon name="account-multiple" size={iconSize.md} color={colors.accent} />
              <Text style={[styles.statNumber, { color: colors.text }]}>
                {stats.peopleCount}
              </Text>
              <Text style={[styles.statLabel, { color: colors.textTertiary }]}>
                Personas
              </Text>
            </View>
          </View>
        )}
        <View style={[styles.analysisRow, styles.analysisRowGap]}>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.border1,
              {
                backgroundColor: colors.surfaceAlt,
                borderColor: colors.border,
              },
            ]}
            onPress={() => navigation.navigate('Duplicates')}
          >
            <Icon name="content-copy" size={iconSize.sm} color={colors.text} />
            <Text style={[styles.actionBtnText, { color: colors.text }]}>
              Duplicados
            </Text>
          </TouchableOpacity>
        </View>
        <View
          style={[
            styles.statsCard,
            styles.statsCardTop,
            { backgroundColor: colors.cardBg },
          ]}
        >
          <View style={styles.flex1}>
            <Text
              style={[styles.syncLabel, { color: colors.text }]}
            >
              Sincronización automática (solo Wi-Fi)
            </Text>
            <Text
              style={[styles.syncSubLabel, { color: colors.textSecondary }]}
            >
              {lastSyncLabel
                ? `Última sync: ${lastSyncLabel}`
                : 'Sin sincronizar aún (últimos 30 días)'}
            </Text>
          </View>
          <Switch
            value={autoSyncEnabled}
            onValueChange={handleAutoSyncToggle}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#fff"
          />
        </View>
        {autoSyncEnabled && (
          <View style={styles.syncBtnRow}>
            {syncing ? (
              <TouchableOpacity
                style={[styles.actionBtn, styles.cancelBtn, styles.flex1]}
                onPress={handleCancelSync}
              >
                <Icon name="close" size={iconSize.sm} color="#fff" />
                <Text style={styles.actionBtnText}>Cancelar</Text>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    styles.flex1,
                    { backgroundColor: colors.primary },
                  ]}
                  onPress={() => handleSyncNow()}
                >
                  <Icon name="sync" size={iconSize.sm} color={colors.onPrimary} />
                  <Text style={[styles.actionBtnText, { color: colors.onPrimary }]}>Sync ahora</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    styles.flex1,
                    styles.border1,
                    {
                      backgroundColor: colors.cardBg,
                      borderColor: colors.primary,
                    },
                  ]}
                  onPress={() => handleSyncNow(true)}
                >
                  <Icon name="refresh" size={iconSize.sm} color={colors.primary} />
                  <Text
                    style={[styles.actionBtnText, { color: colors.primary }]}
                  >
                    Sincronizar todo
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        <View
          style={[
            styles.statsCard,
            styles.statsCardTop,
            { backgroundColor: colors.cardBg },
          ]}
        >
          <View style={styles.flex1}>
            <Text style={[styles.syncLabel, { color: colors.text }]}>
              Espacio en el teléfono
            </Text>
            <Text
              style={[styles.syncSubLabel, { color: colors.textSecondary }]}
            >
              {usage
                ? `Caché ${formatMB(usage.cache)} · Sin conexión ${formatMB(usage.offline)}`
                : 'Calculando…'}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.border1,
              {
                backgroundColor: colors.surfaceAlt,
                borderColor: colors.border,
              },
            ]}
            onPress={handleClearCache}
          >
            <Text style={[styles.actionBtnText, { color: colors.text }]}>
              Limpiar caché
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.analysisRow, styles.analysisRowGapTop]}>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.border1,
              {
                backgroundColor: colors.surfaceAlt,
                borderColor: colors.border,
              },
            ]}
            onPress={() => navigation.navigate('Trash')}
          >
            <Icon name="delete-sweep" size={iconSize.sm} color={colors.text} />
            <Text style={[styles.actionBtnText, { color: colors.text }]}>
              Papelera
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.actionBtn,
              styles.border1,
              {
                backgroundColor: colors.surfaceAlt,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setShowDatePicker(true)}
          >
            <Icon name="calendar-range" size={iconSize.sm} color={colors.text} />
            <Text style={[styles.actionBtnText, { color: colors.text }]}>
              Por fecha
            </Text>
          </TouchableOpacity>
        </View>

        <Modal visible={showDatePicker} transparent animationType="slide">
          <View style={styles.modalOverlay}>
            <View
              style={[
                styles.modalContent,
                { backgroundColor: colors.background },
              ]}
            >
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  {selectingEnd
                    ? 'Selecciona fecha fin'
                    : 'Selecciona fecha inicio'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setShowDatePicker(false)
                    setDateFrom(null)
                    setDateTo(null)
                    setSelectingEnd(false)
                  }}
                >
                  <Icon name="close" size={iconSize.md} color={colors.text} />
                </TouchableOpacity>
              </View>
              {dateFrom && (
                <Text
                  style={[
                    styles.dateRangeInfo,
                    { color: colors.textSecondary },
                  ]}
                >
                  Desde: {dateFrom}
                  {dateTo ? `  Hasta: ${dateTo}` : ''}
                </Text>
              )}
              <LazyCalendar
                onDayPress={(day: { dateString: string }) => {
                  if (!selectingEnd) {
                    setDateFrom(day.dateString)
                    setSelectingEnd(true)
                  } else {
                    setDateTo(day.dateString)
                  }
                }}
                markedDates={{
                  ...(dateFrom
                    ? {
                        [dateFrom]: {
                          selected: true,
                          startingDay: true,
                          color: colors.primary,
                          textColor: colors.onPrimary,
                        },
                      }
                    : {}),
                  ...(dateTo
                    ? {
                        [dateTo]: {
                          selected: true,
                          endingDay: true,
                          color: colors.primary,
                          textColor: colors.onPrimary,
                        },
                      }
                    : {}),
                  ...(dateFrom && dateTo
                    ? Object.fromEntries(
                        (() => {
                          const dates: [string, any][] = []
                          const start = new Date(dateFrom)
                          const end = new Date(dateTo)
                          for (
                            let d = new Date(start);
                            d <= end;
                            d.setDate(d.getDate() + 1)
                          ) {
                            const ds = d.toISOString().slice(0, 10)
                            if (ds !== dateFrom && ds !== dateTo) {
                              dates.push([
                                ds,
                                {
                                  selected: true,
                                  color: colors.primary + '44',
                                },
                              ])
                            }
                          }
                          return dates
                        })(),
                      )
                    : {}),
                }}
                markingType="period"
                theme={{
                  todayTextColor: colors.primary,
                  selectedDayBackgroundColor: colors.primary,
                  selectedDayTextColor: colors.onPrimary,
                  arrowColor: colors.primary,
                  calendarBackground: colors.background,
                  dayTextColor: colors.text,
                  monthTextColor: colors.text,
                  textDisabledColor: colors.textTertiary,
                }}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[
                    styles.modalBtn,
                    styles.border1,
                    {
                      backgroundColor: colors.surfaceAlt,
                      borderColor: colors.border,
                    },
                  ]}
                  onPress={() => {
                    setDateFrom(null)
                    setDateTo(null)
                    setSelectingEnd(false)
                  }}
                >
                  <Text style={[styles.modalBtnText, { color: colors.text }]}>
                    Limpiar
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: colors.primary }]}
                  onPress={async () => {
                    if (!dateFrom || !dateTo) {
                      Alert.alert('Selecciona fecha inicio y fin')
                      return
                    }
                    setShowDatePicker(false)
                    try {
                      const { exportId } = await exportByDate(dateFrom, dateTo)
                      showToast({
                        message: 'Exportación iniciada',
                        type: 'info',
                      })
                      watchExport(exportId, Alert.alert)
                    } catch {
                      showToast({
                        message: 'No se pudieron exportar las fotos',
                        type: 'error',
                      })
                    }
                    setDateFrom(null)
                    setDateTo(null)
                    setSelectingEnd(false)
                  }}
                >
                  <Text style={[styles.modalBtnText, { color: colors.onPrimary }]}>
                    Exportar
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Nombre
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBg,
            },
          ]}
          value={name}
          onChangeText={setName}
          placeholder="Tu nombre"
          placeholderTextColor={colors.textTertiary}
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Email
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBg,
            },
          ]}
          value={email}
          onChangeText={setEmail}
          placeholder="tu@email.com"
          keyboardType="email-address"
          autoCapitalize="none"
          placeholderTextColor={colors.textTertiary}
        />

        <View
          style={[styles.divider, { backgroundColor: colors.borderLight }]}
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Contraseña actual
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBg,
            },
          ]}
          value={currentPassword}
          onChangeText={setCurrentPassword}
          placeholder="Dejar vacío si no cambias"
          secureTextEntry
          placeholderTextColor={colors.textTertiary}
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Nueva contraseña
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: colors.inputBg,
            },
          ]}
          value={newPassword}
          onChangeText={setNewPassword}
          placeholder="Mínimo 6 caracteres"
          secureTextEntry
          placeholderTextColor={colors.textTertiary}
        />

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Guardar cambios</Text>
          )}
        </TouchableOpacity>

        <View
          style={[styles.divider, { backgroundColor: colors.borderLight }]}
        />

        <TouchableOpacity
          style={styles.themeRow}
          onPress={() => setThemeMode(nextMode)}
        >
          <View style={styles.themeRowLeft}>
            <Icon name={modeIcons[themeMode]} size={iconSize.md} color={colors.text} />
            <Text style={[styles.themeLabel, { color: colors.text }]}>
              Tema
            </Text>
          </View>
          <View style={styles.themeRowRight}>
            <Text style={[styles.themeValue, { color: colors.textSecondary }]}>
              {modeLabels[themeMode]}
            </Text>
            <Icon name="chevron-right" size={iconSize.md} color={colors.textTertiary} />
          </View>
        </TouchableOpacity>

        {biometricAvailable && (
          <TouchableOpacity
            style={styles.themeRow}
            onPress={async () => {
              if (biometricEnabled) {
                await disableBiometric()
              } else {
                const ok = await promptBiometrics(
                  'Activar inicio con ' + biometricLabel,
                )
                if (ok) await enableBiometric()
              }
            }}
          >
            <View style={styles.themeRowLeft}>
              <Icon name="fingerprint" size={iconSize.md} color={colors.text} />
              <Text style={[styles.themeLabel, { color: colors.text }]}>
                Inicio con {biometricLabel}
              </Text>
            </View>
            <View style={styles.themeRowRight}>
              <Text
                style={[styles.themeValue, { color: colors.textSecondary }]}
              >
                {biometricEnabled ? 'Activado' : 'Desactivado'}
              </Text>
              <Icon
                name="chevron-right"
                size={iconSize.md}
                color={colors.textTertiary}
              />
            </View>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.logout} onPress={logout}>
          <Text style={[styles.logoutText, { color: colors.danger }]}>
            Cerrar sesión
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: spacing.lg },
  label: { fontSize: 14, fontWeight: '600', marginTop: spacing.md, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    fontSize: 16,
  },
  divider: { height: 1, marginVertical: spacing.md },
  button: {
    borderRadius: radius.sm,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  logout: { marginTop: spacing.lg, alignItems: 'center' },
  logoutText: { fontSize: 16 },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.xxs,
  },
  themeRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  themeRowRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  themeLabel: { fontSize: 16 },
  themeValue: { fontSize: 14 },
  statsCard: {
    flexDirection: 'row',
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.xs,
    alignItems: 'center',
  },
  statItem: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1, height: 40 },
  statNumber: { fontFamily: fontFamily.mono, fontSize: 22, marginTop: spacing.xxs },
  statLabel: { fontSize: 12, marginTop: 2 },
  analysisRow: { flexDirection: 'row', marginTop: spacing.xs },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: radius.sm,
    gap: 6,
  },
  actionBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  modalTitle: { fontSize: 17, fontWeight: '600' },
  dateRangeInfo: { fontSize: 13, marginBottom: spacing.xs, textAlign: 'center' },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  modalBtnText: { fontSize: 15, fontWeight: '600' },
  flex1: { flex: 1 },
  syncBtnRow: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  analysisRowGap: { gap: spacing.xs },
  analysisRowGapTop: { gap: spacing.xs, marginTop: spacing.xs },
  border1: { borderWidth: 1 },
  statNumberLarge: { fontSize: 18 },
  statsCardTop: { marginTop: spacing.sm, alignItems: 'center' },
  syncLabel: { fontWeight: '600', fontSize: 15 },
  syncSubLabel: { fontSize: 12, marginTop: 2 },
  cancelBtn: { backgroundColor: '#ef4444' },
})
