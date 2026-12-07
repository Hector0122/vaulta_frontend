import React from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import type { ThemeColors } from '../../theme'
import { radius, iconSize, spacing } from '../../tokens'

type Props = {
  error: string | null
  colors: ThemeColors
  rangeStart: string | null
  favoritesOnly: boolean
  searchQuery: string
  loadPhotos: () => void
}

export function HomeEmptyState({
  error,
  colors,
  rangeStart,
  favoritesOnly,
  searchQuery,
  loadPhotos,
}: Props) {
  if (error) {
    return (
      <View style={styles.stateContainer}>
        <Icon
          name="alert-circle-outline"
          size={iconSize.xl}
          color={colors.textTertiary}
        />
        <Text style={[styles.stateText, { color: colors.textSecondary }]}>
          {error}
        </Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={() => loadPhotos()}
        >
          <Text style={[styles.retryText, { color: colors.onPrimary }]}>Reintentar</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <View
      style={styles.centerContainer}
    >
      <Icon
        name="image-multiple-outline"
        size={iconSize.xl}
        color={colors.textTertiary}
      />
      {rangeStart || favoritesOnly || searchQuery ? (
        <>
          <Text
            style={[styles.stateText, { color: colors.textSecondary }]}
          >
            Sin resultados
          </Text>
          <Text
            style={[styles.stateSubtext, { color: colors.textTertiary }]}
          >
            {searchQuery
              ? `No se encontraron fotos para "${searchQuery}"`
              : 'No hay fotos que coincidan con este filtro'}
          </Text>
        </>
      ) : (
        <>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            No hay fotos aún
          </Text>
          <Text
            style={[styles.stateSubtext, { color: colors.textTertiary }]}
          >
            Sube tu primera foto
          </Text>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stateContainer: {
    alignItems: 'center',
    paddingHorizontal: spacing.xxl,
    paddingVertical: 60,
  },
  stateText: { fontSize: 18, marginTop: spacing.md, textAlign: 'center' },
  stateSubtext: { fontSize: 14, marginTop: spacing.xs, textAlign: 'center' },
  retryButton: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  retryText: { fontSize: 16 },
})
