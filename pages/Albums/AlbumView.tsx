import React, { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  TextInput,
} from 'react-native'
import { NitroImage } from 'react-native-nitro-image'
import { useNavigation, useRoute } from '@react-navigation/native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import LazyCalendar from '../../components/LazyCalendar'
import { useTheme } from '../../theme'
import { radius, iconSize, spacing } from '../../tokens'
import {
  authenticatedGet,
  exportAlbum,
  watchExport,
  removePhotosFromAlbum,
  updateAlbum,
} from '../../api/client'
import { useToast } from '../../context/ToastContext'
import type { StackNavProp, AlbumViewRouteProp } from '../../types/navigation'

type Photo = { id: string; uri: string; fullUri?: string; largeUri?: string | null; createdAt: string }

export default function AlbumView() {
  const route = useRoute<AlbumViewRouteProp>()
  const navigation = useNavigation<StackNavProp>()
  const { albumId, albumName } = route.params
  const { colors } = useTheme()
  const [photos, setPhotos] = useState<Photo[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const { showToast } = useToast()

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selecting, setSelecting] = useState(false)

  const [showDateFilter, setShowDateFilter] = useState(false)
  const [dateFrom, setDateFrom] = useState<string | null>(null)
  const [dateTo, setDateTo] = useState<string | null>(null)
  const [filterActive, setFilterActive] = useState(false)

  const [showRename, setShowRename] = useState(false)
  const [renameText, setRenameText] = useState(albumName)

  const colCount = 3
  const gap = 4

  const fetchPhotos = useCallback(
    async (from?: string | null, to?: string | null) => {
      try {
        const data = await authenticatedGet<{ photos: any[] }>(`albums/${albumId}/photos`)
        let filtered = data.photos.map(p => ({
          id: p.id,
          uri: p.uri,
          createdAt: p.createdAt,
        }))
        if (from && to) {
          const start = new Date(from + 'T00:00:00').getTime()
          const end = new Date(to + 'T23:59:59').getTime()
          filtered = filtered.filter(p => {
            const t = new Date(p.createdAt).getTime()
            return t >= start && t <= end
          })
        }
        filtered.sort((a, b) => {
          const da = new Date(a.createdAt).getTime()
          const db = new Date(b.createdAt).getTime()
          return db - da || b.id.localeCompare(a.id)
        })
        setPhotos(filtered)
      } catch (e) {
        console.warn('AlbumView fetchPhotos error:', e)
        setPhotos([])
      }
    },
    [albumId],
  )

  const headerRight = useCallback(
    () => (
      <TouchableOpacity
        onPress={() => setShowRename(true)}
        style={styles.headerRightBtn}
      >
        <Icon name="pencil-outline" size={iconSize.md} color={colors.primary} />
      </TouchableOpacity>
    ),
    [colors],
  )

  useEffect(() => {
    navigation.setOptions({
      title: albumName,
      headerRight,
    })
    ;(async () => {
      setLoading(true)
      await fetchPhotos()
      setLoading(false)
    })()
  }, [albumId, albumName, navigation, colors, fetchPhotos, headerRight])

  const onRefresh = async () => {
    setRefreshing(true)
    await fetchPhotos(dateFrom, dateTo)
    setRefreshing(false)
  }

  const rows: Photo[][] = []
  for (let i = 0; i < photos.length; i += colCount) {
    rows.push(photos.slice(i, i + colCount))
  }

  const toggleSelect = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      if (next.size === 0) setSelecting(false)
      return next
    })
  }, [])

  function clearSelection() {
    setSelected(new Set())
    setSelecting(false)
  }

  const renderItem = useCallback(
    ({ item: row }: { item: Photo[] }) => (
      <View style={styles.row}>
        {row.map((photo, itemIndex) => {
          const isSelected = selected.has(photo.id)
          return (
            <TouchableOpacity
              key={photo.id}
              onPress={() => {
                if (selecting) {
                  toggleSelect(photo.id)
                  return
                }
                navigation.navigate('PhotoPreview', {
                  photos: photos.map(p => ({ uri: p.uri, fullUri: p.fullUri || p.uri, largeUri: p.largeUri, id: p.id })),
                  initialIndex: photos.indexOf(photo),
                })
              }}
              onLongPress={() => {
                setSelecting(true)
                toggleSelect(photo.id)
              }}
              style={{
                flex: 1,
                marginBottom: gap,
                marginRight: itemIndex !== row.length - 1 ? gap : 0,
                overflow: 'hidden',
              }}
            >
              <NitroImage
                image={{ url: photo.uri }}
                style={{ flex: 1, aspectRatio: 1, opacity: isSelected ? 0.6 : 1 }}
                resizeMode="cover"
              />
              {isSelected && (
                <View
                  style={[
                    styles.checkOverlay,
                    { backgroundColor: colors.primary + 'cc' },
                  ]}
                >
                  <Icon name="check" size={iconSize.md} color={colors.onPrimary} />
                </View>
              )}
            </TouchableOpacity>
          )
        })}
      </View>
    ),
    [selected, selecting, photos, navigation, colors, toggleSelect],
  )

  async function handleRemove() {
    if (selected.size === 0) return
    Alert.alert('Quitar fotos', `¿Quitar ${selected.size} foto(s) del álbum?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          try {
            await removePhotosFromAlbum(albumId, Array.from(selected))
            showToast({ message: `${selected.size} foto(s) quitadas del álbum`, type: 'success' })
            setPhotos(prev => prev.filter(p => !selected.has(p.id)))
            clearSelection()
          } catch {
            Alert.alert('Error', 'No se pudieron quitar las fotos')
          }
        },
      },
    ])
  }

  async function handleSetCover() {
    if (selected.size === 0) return
    const id = Array.from(selected)[0]
    try {
      await updateAlbum(albumId, { coverPhotoId: id })
      clearSelection()
      showToast({ message: 'Portada actualizada', type: 'success' })
    } catch {
      Alert.alert('Error', 'No se pudo establecer la portada')
    }
  }

  async function handleRename() {
    if (!renameText.trim()) return
    try {
      await updateAlbum(albumId, { name: renameText.trim() })
      setShowRename(false)
      navigation.setOptions({ title: renameText.trim() })
    } catch {
      Alert.alert('Error', 'No se pudo renombrar')
    }
  }

  function applyDateFilter() {
    if (dateFrom && dateTo) {
      setFilterActive(true)
      setShowDateFilter(false)
      fetchPhotos(dateFrom, dateTo)
    }
  }

  function clearDateFilter() {
    setDateFrom(null)
    setDateTo(null)
    setFilterActive(false)
    fetchPhotos()
  }

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator
          size="large"
          color={colors.primary}
          style={styles.loadingCentered}
        />
      </View>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.surfaceAlt,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.topCount, { color: colors.textSecondary }]}>
          {photos.length} foto(s)
          {filterActive ? ' (filtradas)' : ''}
        </Text>
        <View style={styles.topActions}>
          <TouchableOpacity
            style={styles.topBtn}
            onPress={() => setShowDateFilter(true)}
          >
            <Icon name="calendar-range" size={iconSize.sm} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.topBtn, { backgroundColor: colors.primary }]}
            onPress={async () => {
              try {
                const { exportId } = await exportAlbum(albumId)
                watchExport(exportId, Alert.alert)
                showToast({ message: 'Exportación iniciada', type: 'info' })
              } catch {
                showToast({ message: 'No se pudo exportar', type: 'error' })
              }
            }}
          >
            <Icon name="file-download-outline" size={iconSize.sm} color={colors.onPrimary} />
            <Text style={[styles.topBtnText, { color: colors.onPrimary }]}>Exportar</Text>
          </TouchableOpacity>
        </View>
      </View>

      {filterActive && (
        <TouchableOpacity
          style={[
            styles.filterChip,
            { backgroundColor: colors.primary + '18' },
          ]}
          onPress={clearDateFilter}
        >
          <Icon name="close" size={iconSize.sm} color={colors.primary} />
          <Text style={[styles.filterChipText, { color: colors.primary }]}>
            {dateFrom} – {dateTo}
          </Text>
        </TouchableOpacity>
      )}

      {selecting && (
        <View
          style={[
            styles.actionBar,
            {
              backgroundColor: colors.primary,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.actionCount, { color: colors.onPrimary }]}>
            {selected.size} seleccionada(s)
          </Text>
          <View style={styles.actionActions}>
            <TouchableOpacity style={styles.actionBtn} onPress={handleSetCover}>
              <Icon name="image-outline" size={iconSize.sm} color={colors.onPrimary} />
              <Text style={[styles.actionBtnLabel, { color: colors.onPrimary }]}>Portada</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={handleRemove}>
              <Icon name="minus-circle-outline" size={iconSize.sm} color={colors.onPrimary} />
              <Text style={[styles.actionBtnLabel, { color: colors.onPrimary }]}>Quitar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionBtn} onPress={clearSelection}>
              <Icon name="close" size={iconSize.sm} color={colors.onPrimary} />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {photos.length === 0 && !selecting ? (
        <View style={styles.emptyState}>
          <Icon name="image-multiple-outline" size={iconSize.xl} color={colors.textTertiary} />
          <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
            {filterActive
              ? 'Sin resultados para este filtro'
              : 'Este álbum está vacío'}
          </Text>
          {filterActive && (
            <TouchableOpacity
              style={[styles.addBtn, { backgroundColor: colors.primary }]}
              onPress={clearDateFilter}
            >
              <Text style={[styles.addBtnText, { color: colors.onPrimary }]}>Limpiar filtro</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(_, i) => String(i)}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          renderItem={renderItem}
          contentContainerStyle={styles.list}
        />
      )}

      {/* ── Date filter modal ── */}
      <Modal visible={showDateFilter} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalContent,
              { backgroundColor: colors.background },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Filtrar por fecha
              </Text>
              <TouchableOpacity onPress={() => setShowDateFilter(false)}>
                <Icon name="close" size={iconSize.md} color={colors.text} />
              </TouchableOpacity>
            </View>
            <LazyCalendar
              onDayPress={(day: { dateString: string }) => {
                if (!dateFrom || (dateFrom && dateTo)) {
                  setDateFrom(day.dateString)
                  setDateTo(null)
                } else {
                  if (day.dateString < dateFrom) {
                    setDateTo(dateFrom)
                    setDateFrom(day.dateString)
                  } else {
                    setDateTo(day.dateString)
                  }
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
                        const d: [string, any][] = []
                        const s = new Date(dateFrom)
                        const e = new Date(dateTo)
                        for (
                          let d2 = new Date(s);
                          d2 <= e;
                          d2.setDate(d2.getDate() + 1)
                        ) {
                          const ds = d2.toISOString().slice(0, 10)
                          if (ds !== dateFrom && ds !== dateTo)
                            d.push([
                              ds,
                              { selected: true, color: colors.primary + '44' },
                            ])
                        }
                        return d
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
                  styles.modalBtnOutline,
                  {
                    backgroundColor: colors.surfaceAlt,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => {
                  setDateFrom(null)
                  setDateTo(null)
                  setShowDateFilter(false)
                }}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>
                  Cancelar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
                disabled={!dateFrom || !dateTo}
                onPress={applyDateFilter}
              >
                <Text style={[styles.modalBtnText, { color: colors.onPrimary }]}>
                  Aplicar
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Rename modal ── */}
      <Modal visible={showRename} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View
            style={[styles.renameCard, { backgroundColor: colors.background }]}
          >
            <Text
              style={[
                styles.modalTitle,
                { color: colors.text },
                styles.modalTitleSpaced,
              ]}
            >
              Renombrar álbum
            </Text>
            <TextInput
              style={[
                styles.renameInput,
                {
                  borderColor: colors.border,
                  color: colors.text,
                  backgroundColor: colors.inputBg,
                },
              ]}
              value={renameText}
              onChangeText={setRenameText}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[
                  styles.modalBtn,
                  styles.modalBtnOutline,
                  {
                    backgroundColor: colors.surfaceAlt,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => setShowRename(false)}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>
                  Cancelar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
                onPress={handleRename}
              >
                <Text style={[styles.modalBtnText, { color: colors.onPrimary }]}>
                  Guardar
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingHorizontal: spacing.xxs },
  row: { flexDirection: 'row' },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { fontSize: 16, marginTop: spacing.md },
  addBtn: {
    marginTop: spacing.md,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  addBtnText: { fontWeight: '600' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
  },
  topCount: { fontSize: 13 },
  topBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  topBtnText: { fontSize: 13, fontWeight: '600' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginHorizontal: spacing.sm,
    marginVertical: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    gap: spacing.xxs,
  },
  filterChipText: { fontSize: 12, fontWeight: '500' },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
  },
  actionCount: { fontSize: 13, fontWeight: '600' },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xxs,
  },
  actionBtnLabel: { fontSize: 12 },
  checkOverlay: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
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
  modalActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  modalBtn: {
    flex: 1,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  modalBtnText: { fontSize: 15, fontWeight: '600' },
  renameCard: {
    marginHorizontal: spacing.xxl,
    borderRadius: radius.md,
    padding: spacing.xl,
    elevation: 8,
  },
  renameInput: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
    fontSize: 16,
  },
  headerRightBtn: { marginRight: spacing.md },
  loadingCentered: { flex: 1 },
  topActions: { flexDirection: 'row', gap: spacing.xs },
  actionActions: { flexDirection: 'row', gap: spacing.xxs },
  modalBtnOutline: { borderWidth: 1 },
  modalTitleSpaced: { marginBottom: spacing.sm },
})
