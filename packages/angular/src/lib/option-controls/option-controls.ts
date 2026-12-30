import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { OptionSpec, OptionValue } from '@ember.ngo/speech-cascade';

/** Builds a control for each option that a backend declares. */
@Component({
  selector: 'sc-option-controls',
  templateUrl: './option-controls.html',
  styleUrls: ['../controls.css', './option-controls.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OptionControls {
  readonly specs = input.required<OptionSpec[]>();
  readonly values = input<Record<string, OptionValue>>({});
  readonly changed = output<{ id: string; value: OptionValue }>();

  protected valueOf(spec: OptionSpec): OptionValue {
    return this.values()[spec.id] ?? spec.default;
  }

  protected set(id: string, value: OptionValue): void {
    this.changed.emit({ id, value });
  }
}
