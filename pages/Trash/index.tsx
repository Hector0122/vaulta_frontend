import React, { useState, useCallback } from 'react'
import {
  View,
  Text,
  FlatList,
  Image,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import { useTheme } from '../../theme'
import { useToast } from '../../context/ToastContext'
import { radius, iconSize, spacing } from '../../tokens'
import {
  getTrash,
  restorePhoto,
  permanentlyDeletePhoto,
  emptyTrash,
} from '../../api/client'

type TrashItem = {
  id: string
  uri: string
  filename: string
  deletedAt: string
  size: number
}

function TrashItemCard({
  item,
  colors,
  onRestore,
  onDelete,
}: {
  item: TrashItem
  colors: any
  onRestore: (id: string) => void
  onDelete: (id: string) => void
}) {
  const [imgError, setImgError] = useState(false)

  return (
    <View style={[styles.card, { backgroundColor: colors.cardBg }]}>
      {imgError ? (
        <View
          style={[
            styles.thumb,
            {
              backgroundColor: colors.inputBg,
              justifyContent: 'center',
              alignItems: 'center',
            },
          ]}
        >
          <Icon name="image-broken-variant" size={iconSize.md} color={colors.textTertiary} />
        </View>
      ) : (
        <Image
          source={{ uri: item.uri }}
          style={styles.thumb}
          onError={() => setImgError(true)}
        />
      )}
      <View style={styles.info}>
        <Text
          style={[styles.filename, { color: colors.text }]}
          numberOfLines={1}
        >
          {item.filename}
        </Text>
        <Text style={[styles.date, { color: colors.textTertiary }]}>
          {daysLeftLabel(item.deletedAt)}
        </Text>
      </View>
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={() => onRestore(item.id)}
          style={styles.actionBtn}
        >
          <Icon name="restore" size={iconSize.md} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => onDelete(item.id)}
          style={styles.actionBtn}
        >
          <Icon name="delete-forever" size={iconSize.md} color={colors.danger} />
        </TouchableOpacity>
      </View>
    </View>
  )
}

// Matches cleanExpiredTrash in the backend's photos.service.ts.
const TRASH_DAYS = 30

function daysLeftLabel(deletedAt: string): string {
  const days = Math.ceil(
    TRASH_DAYS - (Date.now() - new Date(deletedAt).getTime()) / 86400000,
  )
  return days <= 1 ? 'Se borra hoy' : `Se borra en ${days} días`
}

export default function TrashScreen() {
  const { colors } = useTheme()
  const { showToast } = useToast()
  const [items, setItems] = useState<TrashItem[]>([])
  const [loading, setLoading] = useState(true)
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const fetchTrash = useCallback(async () => {
    setLoading(true)
    try {
      const data = await getTrash()
      setItems(data.photos ?? [])
      setNextToken(data.nextToken ?? null)
    } catch {
      setItems([])
      setNextToken(null)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadMore = useCallback(async () => {
    if (!nextToken || loadingMore) return
    setLoadingMore(true)
    try {
      const data = await getTrash(nextToken)
      setItems(prev => [...prev, ...(data.photos ?? [])])
      setNextToken(data.nextToken ?? null)
    } catch {
      // keep what we have; user can retry by scrolling again
    } finally {
      setLoadingMore(false)
    }
  }, [nextToken, loadingMore])

  useFocusEffect(
    useCallback(() => {
      fetchTrash()
    }, [fetchTrash]),
  )

  const handleRestore = useCallback(
    async (id: string) => {
      try {
        await restorePhoto(id)
        fetchTrash()
      } catch {
        Alert.alert('Error', 'No se pudo restaurar')
      }
    },
    [fetchTrash],
  )

  const handlePermanentDelete = useCallback(
    async (id: string) => {
      Alert.alert(
        'Eliminar permanentemente',
        'Esta foto se borrará de S3 y no podrá recuperarse.',
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Eliminar',
            style: 'destructive',
            onPress: async () => {
              try {
                await permanentlyDeletePhoto(id)
                fetchTrash()
              } catch {
                Alert.alert('Error', 'No se pudo eliminar')
              }
            },
          },
        ],
      )
    },
    [fetchTrash],
  )

  async function handleEmptyTrash() {
    Alert.alert(
      'Vaciar papelera',
      'Se borrarán todas las fotos permanentemente. ¿Estás seguro?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Vaciar',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await emptyTrash()
              fetchTrash()
              showToast({
                message: `${res.deleted} fotos eliminadas permanentemente`,
                type: 'success',
              })
            } catch (e: unknown) {
              const msg =
                e instanceof Error ? e.message : 'Error desconocido'
              Alert.alert('Error', `No se pudo vaciar la papelera: ${msg}`)
            }
          },
        },
      ],
    )
  }

  const renderItem = useCallback(
    ({ item }: { item: TrashItem }) => (
      <TrashItemCard
        item={item}
        colors={colors}
        onRestore={handleRestore}
        onDelete={handlePermanentDelete}
      />
    ),
    [colors, handleRestore, handlePermanentDelete],
  )

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator
          size="large"
          color={colors.primary}
          style={styles.fill}
        />
      </View>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {items.length === 0 ? (
        <View style={styles.emptyState}>
          <Icon name="delete-sweep" size={iconSize.xl} color={colors.textTertiary} />
          <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
            Papelera vacía
          </Text>
        </View>
      ) : (
        <View style={styles.fill}>
          <TouchableOpacity
            style={styles.emptyAllBtn}
            onPress={handleEmptyTrash}
          >
            <Icon name="delete-sweep" size={iconSize.md} color="#fff" />
            <Text style={styles.emptyAllText}>Vaciar papelera</Text>
          </TouchableOpacity>
          <Text style={[styles.summary, { color: colors.textSecondary }]}>
            {items.length}
            {nextToken ? '+' : ''} archivo(s) ·{' '}
            {(items.reduce((t, i) => t + (i.size || 0), 0) / 1024 / 1024).toFixed(
              0,
            )}{' '}
            MB · se borran solos a los 30 días
          </Text>
          <FlatList
            data={items}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.list}
            renderItem={renderItem}
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              loadingMore ? (
                <ActivityIndicator color={colors.primary} style={styles.footer} />
              ) : null
            }
          />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  emptyAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#c62828',
    marginHorizontal: spacing.sm,
    marginTop: spacing.xs,
    marginBottom: spacing.xxs,
    paddingVertical: 10,
    borderRadius: radius.sm,
    gap: 6,
  },
  emptyAllText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  container: { flex: 1 },
  list: { padding: spacing.sm },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { fontSize: 16, marginTop: spacing.md },
  summary: { fontSize: 13, textAlign: 'center', marginBottom: spacing.xs },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: radius.sm,
    marginBottom: spacing.xs,
  },
  thumb: { width: 52, height: 52, borderRadius: radius.xs },
  info: { flex: 1, marginLeft: 10 },
  filename: { fontSize: 14, fontWeight: '500' },
  date: { fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', gap: spacing.xxs },
  actionBtn: { padding: 6 },
  fill: { flex: 1 },
  footer: { marginVertical: spacing.md },
})
