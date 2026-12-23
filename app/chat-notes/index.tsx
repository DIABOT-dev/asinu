import { formatDisplayDateTime } from '@/lib/display-date';
import { useGuardedRouter as useRouter } from '@/hooks/useGuardedRouter';
/**
 * Chat Notes — AI chat notes history with pagination
 */
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FeatureLoadingScreen, useFeatureLoading, useShowsFeatureLoadingBrand } from "@/components/state/FeatureLoadingScreen";
import { LoadingIndicator } from '@/components/LoadingIndicator';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { AppModal as Modal } from '../../src/components/AppModal';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppAlertModal, useAppAlert } from '../../src/components/AppAlertModal';
import { ScaledText as Text } from '../../src/components/ScaledText';
import { ScaledTextInput as TextInput } from '../../src/components/ScaledTextInput';
import { chatApi } from '../../src/features/chat/chat.api';
import { useScaledTypography } from '../../src/hooks/useScaledTypography';
import { useLanguageStore } from '../../src/stores/language.store';
import { colors, radius, spacing } from '../../src/styles';
import { useThemeColors } from '../../src/hooks/useThemeColors';
import { showToast } from '../../src/stores/toast.store';
import { ScreenBackButton } from '../../src/components/ScreenHeaderButton';

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50];
const DEFAULT_PAGE_SIZE = 10;

type Note = { id: number; message_text: string; created_at: string };
type FilterMode = 'all' | '7days' | '30days' | 'custom';

function parseDDMMYYYY(text: string): Date | null {
  const parts = text.trim().split('/');
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy || dd < 1 || dd > 31 || mm < 1 || mm > 12 || yyyy < 1900) return null;
  const d = new Date(yyyy, mm - 1, dd);
  if (isNaN(d.getTime())) return null;
  return d;
}

/** Build visible page numbers: [1, 2, 3, ..., 10] */
function getPageNumbers(current: number, total: number): (number | '...')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | '...')[] = [];
  if (current <= 4) {
    pages.push(1, 2, 3, 4, 5, '...', total);
  } else if (current >= total - 3) {
    pages.push(1, '...', total - 4, total - 3, total - 2, total - 1, total);
  } else {
    pages.push(1, '...', current - 1, current, current + 1, '...', total);
  }
  return pages;
}

export default function ChatNotesScreen() {
  const { t } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { language } = useLanguageStore();
  const scaledTypography = useScaledTypography();
  const { isDark } = useThemeColors();
  const styles = useMemo(() => createStyles(scaledTypography), [scaledTypography, isDark]);

  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const showLoading = useFeatureLoading(loading && notes.length === 0);
  const showBrand = useShowsFeatureLoadingBrand();
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [showPageSizeDropdown, setShowPageSizeDropdown] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const { alertState, showAlert, dismissAlert } = useAppAlert();

  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');

  const pageSizeRef = useRef(pageSize);
  pageSizeRef.current = pageSize;

  const hasFetched = useRef(false);

  const fetchNotes = useCallback(async (page = 1, limit?: number, showLoader = true) => {
    const size = limit ?? pageSizeRef.current;
    if (showLoader) setLoading(true);
    try {
      const data = await chatApi.fetchNotes(page, size);
      const notesList = data.notes ?? [];
      setNotes(notesList);
      const pTotal = data.pagination?.total ?? notesList.length;
      const pTotalPages = data.pagination?.totalPages ?? (Math.ceil(pTotal / size) || 1);
      setTotalPages(pTotalPages);
      setTotal(pTotal);
      setCurrentPage(page);
      if (showLoader) flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    } catch {}
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!hasFetched.current) {
        hasFetched.current = true;
        fetchNotes(1);
      } else {
        // Refetch silently without loading indicator on subsequent focuses
        fetchNotes(1, undefined, false);
      }
    }, [fetchNotes])
  );

  const handlePageChange = useCallback((page: number) => {
    if (page < 1 || page > totalPages || page === currentPage) return;
    fetchNotes(page, pageSize);
  }, [totalPages, currentPage, fetchNotes, pageSize]);

  const handlePageSizeChange = useCallback((size: number) => {
    setPageSize(size);
    setShowPageSizeDropdown(false);
    fetchNotes(1, size);
  }, [fetchNotes]);

  const filteredNotes = useMemo(() => {
    if (filterMode === 'all') return notes;
    let fromDate: Date | null = null;
    let toDate: Date | null = null;
    if (filterMode === '7days') {
      fromDate = new Date();
      fromDate.setDate(fromDate.getDate() - 7);
      fromDate.setHours(0, 0, 0, 0);
    } else if (filterMode === '30days') {
      fromDate = new Date();
      fromDate.setDate(fromDate.getDate() - 30);
      fromDate.setHours(0, 0, 0, 0);
    } else if (filterMode === 'custom') {
      fromDate = parseDDMMYYYY(fromText);
      toDate = parseDDMMYYYY(toText);
      if (toDate) toDate.setHours(23, 59, 59, 999);
      if (!fromDate && !toDate) return notes;
    }
    return notes.filter((note) => {
      const noteDate = new Date(note.created_at);
      if (fromDate && noteDate < fromDate) return false;
      if (toDate && noteDate > toDate) return false;
      return true;
    });
  }, [notes, filterMode, fromText, toText]);

  const handleFilterChange = (mode: FilterMode) => {
    setFilterMode(mode);
    if (mode !== 'custom') { setFromText(''); setToText(''); }
  };

  const handleDelete = (note: Note) => {
    showAlert(t('deleteNoteTitle'), t('deleteNoteMsg'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive',
        onPress: async () => {
          try {
            await chatApi.deleteNote(note.id);
            setNotes((prev) => prev.filter((n) => n.id !== note.id));
            setTotal((prev) => Math.max(0, prev - 1));
            showToast(t('noteDeleted'), 'success');
          } catch {
            showToast(t('noteDeleteFailed'), 'error');
          }
        },
      },
    ]);
  };

  const FILTERS: { key: FilterMode; label: string }[] = [
    { key: 'all', label: t('filterAll') },
    { key: '7days', label: t('filter7Days') },
    { key: '30days', label: t('filter30Days') },
    { key: 'custom', label: t('filterCustom') },
  ];

  const pageNumbers = getPageNumbers(currentPage, totalPages);

  return (
    <>
      <AppAlertModal {...alertState} onDismiss={dismissAlert} />

      {/* ── Page size dropdown modal ────────────────── */}
      <Modal visible={showPageSizeDropdown} transparent animationType="fade" onRequestClose={() => setShowPageSizeDropdown(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setShowPageSizeDropdown(false)}>
          <View style={styles.dropdownMenu}>
            <Text style={styles.dropdownTitle}>
              {t('recordsPerPage')}
            </Text>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <Pressable
                key={size}
                style={[styles.dropdownItem, pageSize === size && styles.dropdownItemActive]}
                onPress={() => handlePageSizeChange(size)}
              >
                <Text style={[styles.dropdownItemText, pageSize === size && styles.dropdownItemTextActive]}>
                  {t('recordCount', { count: size })}
                </Text>
                {pageSize === size && <Ionicons name="checkmark" size={18} color={colors.primary} />}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <Stack.Screen
        options={{
          headerShown: !(showLoading && showBrand),
          title: t('chatNotesTitle'),
          headerStyle: { backgroundColor: colors.background },
          headerTitleStyle: { color: colors.textPrimary, fontSize: scaledTypography.scaledSize.md, fontWeight: '700' },
          headerShadowVisible: false,
          headerLeft: () => (
            <ScreenBackButton onPress={() => router.back()} />
          ),
        }}
      />

      <FlatList
        ref={flatListRef}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 120 },
          showLoading && { flexGrow: 1 },
        ]}
        data={showLoading ? [] : filteredNotes}
        keyExtractor={(item) => String(item.id)}
        bounces={false}
        overScrollMode="never"
        ListHeaderComponent={
          <View style={styles.filterContainer}>
            <View style={styles.filterRow}>
              {FILTERS.map((f) => {
                const active = filterMode === f.key;
                return (
                  <Pressable key={f.key} style={[styles.filterChip, active && styles.filterChipActive]} onPress={() => handleFilterChange(f.key)}>
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{f.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {total > 0 && <Text style={styles.totalText}>{t('chatNotesCount', { count: total })}</Text>}
            {filterMode === 'custom' && (
              <View style={styles.customDateRow}>
                <View style={styles.dateInputWrap}>
                  <Text style={styles.dateLabel}>{t('filterFrom')}</Text>
                  <TextInput style={[styles.dateInput, { fontSize: 15 }]} placeholder={t('filterDateFormat')} placeholderTextColor={colors.border} value={fromText} onChangeText={setFromText} keyboardType="number-pad" maxLength={10} />
                </View>
                <View style={styles.dateSeparator}><Ionicons name="arrow-forward" size={16} color={colors.textSecondary} /></View>
                <View style={styles.dateInputWrap}>
                  <Text style={styles.dateLabel}>{t('filterTo')}</Text>
                  <TextInput style={[styles.dateInput, { fontSize: 15 }]} placeholder={t('filterDateFormat')} placeholderTextColor={colors.border} value={toText} onChangeText={setToText} keyboardType="number-pad" maxLength={10} />
                </View>
              </View>
            )}

            {/* Pagination inline */}
            {!loading && totalPages > 0 && (
              <View style={styles.inlinePagination}>
                <View style={styles.pageNumberRow}>
                  <Pressable
                    style={[styles.pageBtn, currentPage === 1 && styles.pageBtnDisabled]}
                    onPress={() => handlePageChange(currentPage - 1)}
                    disabled={currentPage === 1}
                  >
                    <Ionicons name="chevron-back" size={14} color={currentPage === 1 ? colors.border : colors.textPrimary} />
                  </Pressable>
                  {pageNumbers.map((p, idx) =>
                    p === '...' ? (
                      <View key={`dots-${idx}`} style={styles.pageDots}>
                        <Text style={styles.pageDotsText}>...</Text>
                      </View>
                    ) : (
                      <Pressable
                        key={p}
                        style={[styles.pageBtn, currentPage === p && styles.pageBtnActive]}
                        onPress={() => handlePageChange(p as number)}
                      >
                        <Text style={[styles.pageBtnText, currentPage === p && styles.pageBtnTextActive]}>{p}</Text>
                      </Pressable>
                    )
                  )}
                  <Pressable
                    style={[styles.pageBtn, currentPage === totalPages && styles.pageBtnDisabled]}
                    onPress={() => handlePageChange(currentPage + 1)}
                    disabled={currentPage === totalPages}
                  >
                    <Ionicons name="chevron-forward" size={14} color={currentPage === totalPages ? colors.border : colors.textPrimary} />
                  </Pressable>
                </View>
                <Pressable style={styles.pageSizeDropdownBtn} onPress={() => setShowPageSizeDropdown(true)}>
                  <Text style={styles.pageSizeDropdownText}>{t('pageSizeShort', { count: pageSize })}</Text>
                  <MaterialCommunityIcons name="chevron-down" size={16} color={colors.textSecondary} />
                </Pressable>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          showLoading ? <FeatureLoadingScreen /> : (
            <View style={styles.emptyWrap}>
              <Ionicons name="bookmark-outline" size={48} color={colors.border} />
              <Text style={styles.emptyTitle}>{t('chatNotesEmpty')}</Text>
              <Text style={styles.emptyDesc}>{t('chatNotesEmptyHint')}</Text>
            </View>
          )
        }
        ListFooterComponent={
          !showLoading && loading && filteredNotes.length > 0 ? (
            <View style={styles.footerLoader}><LoadingIndicator size="small" color={colors.primary} /></View>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.noteCard}>
            <View style={styles.noteHeader}>
              <Ionicons name="bookmark" size={16} color={colors.premium} />
              <Text style={styles.noteDate}>{formatDisplayDateTime(item.created_at, language === 'vi' ? 'vi-VN' : 'en-US')}</Text>
              <Pressable style={styles.deleteBtn} onPress={() => handleDelete(item)} hitSlop={12}>
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
              </Pressable>
            </View>
            <Text style={styles.noteText}>{item.message_text}</Text>
          </View>
        )}
      />

    </>
  );
}

function createStyles(typography: ReturnType<typeof useScaledTypography>) {
  return StyleSheet.create({
    list: { padding: spacing.lg, gap: spacing.md },
    filterContainer: { gap: spacing.sm, marginBottom: spacing.sm },
    filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    filterChip: {
      paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
      borderRadius: radius.full, backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border,
    },
    filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    filterChipText: { fontSize: typography.size.xs, color: colors.textSecondary, fontWeight: '600' },
    filterChipTextActive: { color: '#fff' },
    totalText: { fontSize: typography.size.xs, color: colors.textSecondary },
    customDateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    dateInputWrap: { flex: 1, gap: 4 },
    dateLabel: { fontSize: typography.size.xs, color: colors.textSecondary, fontWeight: '600' },
    dateInput: {
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
      fontSize: typography.size.sm, color: colors.textPrimary,
    },
    dateSeparator: { paddingBottom: spacing.sm + 2 },
    emptyWrap: { alignItems: 'center', paddingTop: 80, gap: spacing.sm },
    emptyTitle: { fontSize: typography.size.md, fontWeight: '700', color: colors.textPrimary },
    emptyDesc: { fontSize: typography.size.sm, color: colors.textSecondary, textAlign: 'center', lineHeight: 21, paddingHorizontal: spacing.xxl },
    noteCard: {
      backgroundColor: colors.surface, borderRadius: radius.xl,
      padding: spacing.lg, borderWidth: 1, borderColor: colors.border, gap: spacing.sm,
    },
    noteHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    noteDate: { fontSize: typography.size.xs, color: colors.textSecondary, flex: 1 },
    deleteBtn: { padding: 4 },
    noteText: { fontSize: typography.size.sm, color: colors.textPrimary, lineHeight: 22 },
    footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },

    /* ── Pagination ──────────────────────────────────── */
    inlinePagination: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: 8, marginTop: spacing.sm,
    },
    pageNumberRow: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
    },
    pageBtn: {
      width: 30, height: 30, borderRadius: radius.sm,
      alignItems: 'center', justifyContent: 'center',
    },
    pageBtnActive: {
      backgroundColor: colors.primary, borderColor: colors.primary,
    },
    pageBtnDisabled: {
      opacity: 0.4,
    },
    pageBtnText: {
      fontSize: typography.size.xs, fontWeight: '600', color: colors.textPrimary,
    },
    pageBtnTextActive: {
      color: '#fff',
    },
    pageDots: {
      width: 20, height: 30, alignItems: 'center', justifyContent: 'center',
    },
    pageDotsText: {
      fontSize: typography.size.xs, color: colors.textSecondary,
    },

    /* ── Page size dropdown button ───────────────────── */
    pageSizeDropdownBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
      borderRadius: radius.md, backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border,
    },
    pageSizeDropdownText: {
      fontSize: typography.size.xs, color: colors.textSecondary, fontWeight: '600',
    },

    /* ── Dropdown modal ──────────────────────────────── */
    dropdownOverlay: {
      flex: 1, backgroundColor: 'rgba(0,0,0,0.3)',
      justifyContent: 'center', alignItems: 'center',
    },
    dropdownMenu: {
      width: 260, backgroundColor: colors.surface,
      borderRadius: radius.xl, paddingVertical: spacing.md,
      shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 20,
      shadowOffset: { width: 0, height: 10 }, elevation: 10,
    },
    dropdownTitle: {
      fontSize: typography.size.sm, fontWeight: '700', color: colors.textPrimary,
      paddingHorizontal: spacing.lg, paddingBottom: spacing.sm,
      borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: spacing.xs,
    },
    dropdownItem: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    },
    dropdownItemActive: {
      backgroundColor: `${colors.primary}15`,
    },
    dropdownItemText: {
      fontSize: typography.size.sm, color: colors.textPrimary,
    },
    dropdownItemTextActive: {
      color: colors.primary, fontWeight: '700',
    },
  });
}
