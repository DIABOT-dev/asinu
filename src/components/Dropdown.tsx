import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    FlatList,
    Keyboard,
    StyleSheet,
    TouchableOpacity,
    View
} from 'react-native';
import { AppModal as Modal } from './AppModal';
import type { StyleProp, TextStyle, ViewStyle, TextInput as RNTextInputInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useScaledTypography } from '../hooks/useScaledTypography';
import { ScaledText as Text } from './ScaledText';
import { ScaledTextInput as RNTextInput } from './ScaledTextInput';
import { colors, spacing } from '../styles';
import { useThemeColors } from '../hooks/useThemeColors';

export type DropdownOption = {
  id: string;
  label: string;
  subtitle?: string;
  disabled?: boolean;
};

function normalizeSearchTerm(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

interface DropdownProps {
  accessibilityLabel?: string;
  label?: string;
  placeholder?: string;
  options: DropdownOption[];
  value: DropdownOption | null;
  onChange: (option: DropdownOption) => void;
  searchable?: boolean;
  loading?: boolean;
  error?: string;
  leftIcon?: React.ReactNode;
  renderOptionIcon?: (option: DropdownOption) => React.ReactNode;
  triggerStyle?: StyleProp<ViewStyle>;
  triggerTextStyle?: StyleProp<TextStyle>;
  labelStyle?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  showDivider?: boolean;
  chevronColor?: string;
  chevronSize?: number;
}

export function Dropdown({
  accessibilityLabel,
  label,
  placeholder,
  options,
  value,
  onChange,
  searchable = true,
  loading = false,
  error,
  leftIcon,
  renderOptionIcon,
  triggerStyle,
  triggerTextStyle,
  labelStyle,
  containerStyle,
  showDivider = false,
  chevronColor,
  chevronSize = 20,
}: DropdownProps) {
  const { t } = useTranslation('common');
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<RNTextInputInstance>(null);
  const scaledTypography = useScaledTypography();
  const { isDark } = useThemeColors();
  const styles = useMemo(() => StyleSheet.create({
    container: {
      marginBottom: spacing.md,
    },
    label: {
      fontWeight: '600',
      color: colors.textPrimary,
      marginBottom: spacing.xs,
    },
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      minHeight: 48,
    },
    triggerError: {
      borderColor: colors.danger,
    },
    triggerText: {
      color: colors.textPrimary,
      flex: 1,
    },
    triggerTextPlaceholder: {
      color: colors.textSecondary,
    },
    triggerDivider: {
      width: 1,
      height: 24,
      backgroundColor: colors.border,
      marginRight: spacing.sm,
    },
    errorText: {
      color: colors.danger,
      marginTop: spacing.xs / 2,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      padding: spacing.xl,
    },
    modalContent: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      maxHeight: '70%',
      overflow: 'hidden',
    },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.background,
      marginHorizontal: spacing.md,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: 12,
      gap: spacing.sm,
    },
    searchInput: {
      flex: 1,
      paddingVertical: spacing.sm,
      color: colors.textPrimary,
    },
    optionsList: {
      maxHeight: 400,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    optionSelected: {
      backgroundColor: colors.primary + '10',
    },
    optionDisabled: {
      opacity: 0.5,
    },
    optionContent: {
      flex: 1,
    },
    optionIcon: {
      marginRight: spacing.sm,
    },
    optionLabel: {
      color: colors.textPrimary,
      fontWeight: '500',
    },
    optionLabelSelected: {
      color: colors.primary,
      fontWeight: '600',
    },
    optionLabelDisabled: {
      color: colors.textSecondary,
    },
    optionSubtitle: {
      color: colors.textSecondary,
      marginTop: spacing.xs / 2,
    },
    optionSubtitleDisabled: {
      color: colors.textSecondary + '80',
    },
    emptyText: {
      textAlign: 'center',
      color: colors.textSecondary,
      padding: spacing.xl,
    },
  }), [isDark]);
  const displayPlaceholder = placeholder ?? t('select');

  useEffect(() => {
    if (isOpen && searchable) {
      // Delay to allow modal animation
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, searchable]);

  const filteredOptions = searchable && searchQuery
    ? options.filter(opt => 
        normalizeSearchTerm(opt.label).includes(normalizeSearchTerm(searchQuery)) ||
        (opt.subtitle && normalizeSearchTerm(opt.subtitle).includes(normalizeSearchTerm(searchQuery)))
      )
    : options;

  const handleSelect = (option: DropdownOption) => {
    onChange(option);
    setIsOpen(false);
    setSearchQuery('');
    Keyboard.dismiss();
  };

  const renderOption = ({ item }: { item: DropdownOption }) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: value?.id === item.id, disabled: Boolean(item.disabled) }}
      style={[
        styles.option,
        value?.id === item.id && styles.optionSelected,
        item.disabled && styles.optionDisabled
      ]}
      onPress={() => !item.disabled && handleSelect(item)}
      disabled={item.disabled}
    >
      {renderOptionIcon ? <View style={styles.optionIcon}>{renderOptionIcon(item)}</View> : null}
      <View style={styles.optionContent}>
        <Text style={[
          styles.optionLabel,
          { fontSize: scaledTypography.size.md },
          value?.id === item.id && styles.optionLabelSelected,
          item.disabled && styles.optionLabelDisabled
        ]}>
          {item.label}
        </Text>
        {item.subtitle && (
          <Text style={[styles.optionSubtitle, { fontSize: scaledTypography.size.sm }, item.disabled && styles.optionSubtitleDisabled]}>
            {item.subtitle}
          </Text>
        )}
      </View>
      {value?.id === item.id && (
        <Ionicons name="checkmark" size={20} color={colors.primary} />
      )}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, containerStyle]}>
      {label && <Text style={[styles.label, { fontSize: scaledTypography.size.sm }, labelStyle]}>{label}</Text>}
      
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label ?? displayPlaceholder}
        accessibilityState={{ expanded: isOpen, disabled: loading }}
        accessibilityValue={{ text: value?.label || displayPlaceholder }}
        style={[styles.trigger, error && styles.triggerError, triggerStyle]}
        onPress={() => setIsOpen(true)}
        disabled={loading}
      >
        {leftIcon}
        <Text
          style={[
            styles.triggerText,
            { fontSize: scaledTypography.size.md },
            !value && styles.triggerTextPlaceholder,
            triggerTextStyle,
          ]}
          numberOfLines={1}
        >
          {loading ? t('loading') : (value?.label || displayPlaceholder)}
        </Text>
        {showDivider ? <View style={styles.triggerDivider} /> : null}
        <Ionicons 
          name={isOpen ? 'chevron-up' : 'chevron-down'} 
          size={chevronSize}
          color={chevronColor ?? colors.textSecondary}
        />
      </TouchableOpacity>

      {error && <Text style={[styles.errorText, { fontSize: scaledTypography.size.sm }]}>{error}</Text>}

      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
      >
        <TouchableOpacity 
          style={styles.modalOverlay} 
          activeOpacity={1}
          onPress={() => setIsOpen(false)}
        >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            {searchable && (
              <View style={styles.searchContainer}>
                <Ionicons name="search" size={20} color={colors.textSecondary} />
                <RNTextInput
                  ref={searchInputRef}
                  style={[styles.searchInput, { fontSize: 18 }]}
                  placeholder={t('search')}
                  placeholderTextColor={colors.textSecondary}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  autoFocus
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchQuery('')}>
                    <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                )}
              </View>
            )}
            
            <FlatList
              data={filteredOptions}
              renderItem={renderOption}
              keyExtractor={(item) => item.id}
              style={styles.optionsList}
              ListEmptyComponent={
                <Text style={[styles.emptyText, { fontSize: scaledTypography.size.md }]}>
                  {searchQuery ? t('noResults') : t('noDataAvailable')}
                </Text>
              }
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}
