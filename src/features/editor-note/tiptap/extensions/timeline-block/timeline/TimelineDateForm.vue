<script setup lang="ts">
// -----------------------------------------------------------------------
// TimelineDateForm
//
// "Edit dates" in the item menu: the start and end of an item, each as an era
// (CE, BCE, or years ago; the first two are the calendar's) and then either a year
// with an optional month and day, or an amount of years ago. The browser's own date picker can't go before
// year 1, hence the separate fields (see dates.ts, The date form).
//
// Enter saves, Esc cancels. Leaving the month or day empty keeps the date
// year-only or month-only.
// -----------------------------------------------------------------------

import { computed, onMounted, reactive, ref } from 'vue'
import {
  AGO_UNITS,
  dateToFields,
  daysInMonth,
  fieldsToDate,
  firstDay,
  formatDate,
  gregorianHint,
  monthName,
  parseDate,
  switchEra,
  typedYear,
  type DateFields,
  type FormEra,
} from './dates'
import { eraMarker } from '@/shared/time/calendar'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{ start: string; end: string }>()
const emit = defineEmits<{ save: [start: string, end: string]; cancel: [] }>()

function fieldsFor(text: string): DateFields {
  const date = parseDate(text)
  return date ? dateToFields(date) : { era: 'after', year: '', month: '', day: '', amount: '', unit: 'years' }
}

const dates = reactive({ start: fieldsFor(props.start), end: fieldsFor(props.end) })
const error = ref('')
const form = ref<HTMLFormElement | null>(null)

const eras = computed<{ id: FormEra; label: string }[]>(() => [
  { id: 'after', label: eraMarker('after') },
  { id: 'before', label: eraMarker('before') },
  { id: 'ago', label: t('editorNote.timeline.form.ago') },
])

const parts = [
  { key: 'start', label: 'editorNote.timeline.form.start' },
  { key: 'end', label: 'editorNote.timeline.form.end' },
] as const

// Days in the picked month, for the day list (31 until a month and year are known).
function dayCount(fields: DateFields): number {
  const month = Number(fields.month)
  const year = typedYear(fields)
  if (!month || year === null) return 31
  return daysInMonth(year, month)
}

function setEra(key: 'start' | 'end', era: FormEra) {
  dates[key] = switchEra(dates[key], era)
  error.value = ''
}

function setMonth(key: 'start' | 'end', month: string) {
  dates[key].month = month
  if (!month) dates[key].day = ''
  else if (Number(dates[key].day) > dayCount(dates[key])) dates[key].day = String(dayCount(dates[key]))
}

function save() {
  const start = fieldsToDate(dates.start)
  if ('error' in start) return void (error.value = t('editorNote.timeline.form.fieldError', { part: t('editorNote.timeline.form.start'), error: start.error }))
  const end = fieldsToDate(dates.end)
  if ('error' in end) return void (error.value = t('editorNote.timeline.form.fieldError', { part: t('editorNote.timeline.form.end'), error: end.error }))
  if (firstDay(end.date) < firstDay(start.date)) return void (error.value = t('editorNote.timeline.form.endBeforeStart'))
  emit('save', formatDate(start.date), formatDate(end.date))
}

function onKeydown(event: KeyboardEvent) {
  // Enter saves from a field; on the buttons it presses them as usual.
  if (event.key === 'Enter' && event.target instanceof HTMLElement && event.target.matches('input, select')) {
    event.preventDefault()
    save()
  } else if (event.key === 'Escape') {
    event.stopPropagation()
    emit('cancel')
  }
}

onMounted(() => form.value?.querySelector('select')?.focus())
</script>

<template>
  <form ref="form" class="timeline-dates" @submit.prevent="save" @keydown="onKeydown">
    <fieldset v-for="part in parts" :key="part.key" class="timeline-dates__part">
      <legend class="timeline-dates__legend">{{ t(part.label) }}</legend>

      <select
        class="timeline-dates__field timeline-dates__era"
        :value="dates[part.key].era"
        :aria-label="t('editorNote.timeline.form.eraLabel', { part: t(part.label) })"
        @change="setEra(part.key, ($event.target as HTMLSelectElement).value as FormEra)"
      >
        <option v-for="era in eras" :key="era.id" :value="era.id">{{ era.label }}</option>
      </select>

      <div v-if="dates[part.key].era !== 'ago'" class="timeline-dates__row">
        <input
          v-model="dates[part.key].year"
          class="timeline-dates__field timeline-dates__year"
          type="text"
          inputmode="numeric"
          :placeholder="t('editorNote.timeline.form.year')"
          :aria-label="t('editorNote.timeline.form.yearLabel', { part: t(part.label) })"
          @input="error = ''"
        />
        <select
          class="timeline-dates__field timeline-dates__month"
          :value="dates[part.key].month"
          :aria-label="t('editorNote.timeline.form.monthLabel', { part: t(part.label) })"
          @change="setMonth(part.key, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">{{ t('editorNote.timeline.form.month') }}</option>
          <option v-for="month in 12" :key="month" :value="String(month)">{{ monthName(month) }}</option>
        </select>
        <select
          v-model="dates[part.key].day"
          class="timeline-dates__field timeline-dates__day"
          :disabled="!dates[part.key].month"
          :aria-label="t('editorNote.timeline.form.dayLabel', { part: t(part.label) })"
        >
          <option value="">{{ t('editorNote.timeline.form.day') }}</option>
          <option v-for="day in dayCount(dates[part.key])" :key="day" :value="String(day)">{{ day }}</option>
        </select>
      </div>

      <div v-else class="timeline-dates__row">
        <input
          v-model="dates[part.key].amount"
          class="timeline-dates__field timeline-dates__amount"
          type="text"
          inputmode="decimal"
          :placeholder="t('editorNote.timeline.form.amount')"
          :aria-label="t('editorNote.timeline.form.amountLabel', { part: t(part.label) })"
          @input="error = ''"
        />
        <select
          v-model="dates[part.key].unit"
          class="timeline-dates__field timeline-dates__unit"
          :aria-label="t('editorNote.timeline.form.unitLabel', { part: t(part.label) })"
        >
          <option v-for="unit in AGO_UNITS" :key="unit.id" :value="unit.id">{{ t(unit.label) }}</option>
        </select>
      </div>

      <div v-if="gregorianHint(dates[part.key])" class="timeline-dates__hint">{{ `= ${gregorianHint(dates[part.key])}` }}</div>
    </fieldset>

    <p v-if="error" class="timeline-dates__error" role="alert">{{ error }}</p>

    <div class="timeline-dates__actions">
      <button type="button" class="timeline-dates__button" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button type="submit" class="timeline-dates__button timeline-dates__button--primary" >{{ t('common.save') }}</button>
    </div>
  </form>
</template>

<style scoped>
.timeline-dates {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px 4px 4px;
}

.timeline-dates__part {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.timeline-dates__legend {
  padding: 0 2px 4px;
  color: var(--note-timeline-muted-text-color);
  font-size: var(--font-size-xs);
  font-weight: 500;
}

.timeline-dates__row {
  display: flex;
  gap: 6px;
}

.timeline-dates__field {
  box-sizing: border-box;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--menu-input-border-color);
  border-radius: var(--radius-sm);
  outline: none;
  background: var(--note-timeline-input-background);
  color: var(--menu-input-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  user-select: text;
}

.timeline-dates__field:focus {
  border-color: var(--menu-input-border-color-focus);
}

.timeline-dates__field:disabled {
  opacity: 0.5;
}

.timeline-dates__field::placeholder {
  color: var(--menu-input-placeholder-text-color);
}

.timeline-dates__field option {
  background: var(--menu-background);
}

.timeline-dates__year,
.timeline-dates__amount {
  flex: 1;
}

.timeline-dates__month {
  width: 76px;
}

.timeline-dates__day {
  width: 62px;
}

.timeline-dates__unit {
  width: 120px;
}

.timeline-dates__hint {
  padding: 0 2px;
  color: var(--note-timeline-muted-text-color);
  font-size: var(--font-size-xs);
}

.timeline-dates__error {
  margin: 0;
  color: var(--input-error-text-color);
  font-size: var(--font-size-xs);
  line-height: 1.4;
}

.timeline-dates__actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.timeline-dates__button {
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--menu-text-color);
  font-family: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.timeline-dates__button:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
}

.timeline-dates__button--primary {
  background: var(--button-primary-background);
  color: var(--button-primary-text-color);
}

.timeline-dates__button--primary:hover {
  background: var(--button-primary-background-hover);
  filter: brightness(1.15);
}
</style>
