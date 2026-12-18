import { Component, EventEmitter, Input, OnDestroy, Output } from "@angular/core";
import { FormBuilder, FormGroup, Validators } from "@angular/forms";
import { forkJoin, Subscription } from "rxjs";
import { ToastrService } from "ngx-toastr";
import swal from "sweetalert2";
import { PaymentService } from "../../../core/_services/payment.service";
import { LoanService } from "../../../core/_services/loan.service";
import { SharedService } from "../../../core/_services/shared.service";
import { CustomValidators } from "../../validators/custom-validators";

@Component({
  selector: "app-early-settlement",
  standalone: false,
  templateUrl: "./early-settlement.component.html",
  styleUrl: "./early-settlement.component.css",
})
export class EarlySettlementComponent implements OnDestroy {
  @Output() parentFun = new EventEmitter<void>();
  @Input() loan_id = 0;

  valForm: FormGroup;
  schedule: any[] = [];
  expenses: any[] = [];
  showModal = false;
  isLoading = false;
  isSubmitting = false;
  uniqueid = "";
  private subscriptions = new Subscription();

  constructor(
    private sharedService: SharedService,
    private fb: FormBuilder,
    private toastr: ToastrService,
    private paymentService: PaymentService,
    private loanService: LoanService,
  ) {
    this.valForm = this.fb.group({
      discount_percentage: [
        0,
        [
          Validators.required,
          Validators.min(0),
          Validators.max(100),
          CustomValidators.strictDecimal,
        ],
      ],
      installment_due: [{ value: 0, disabled: true }],
      fine_due: [{ value: 0, disabled: true }],
      expenses_due: [{ value: 0, disabled: true }],
      future_interest: [{ value: 0, disabled: true }],
      discount_amount: [{ value: 0, disabled: true }],
      settlement_amount: [{ value: 0, disabled: true }],
      note: [null],
    });

    this.subscriptions.add(
      this.sharedService
        .getEarlySettlementPaymentClickEvent()
        .subscribe(() => this.openModal()),
    );
    this.subscriptions.add(
      this.valForm
        .get("discount_percentage")
        ?.valueChanges.subscribe(() => this.calculateSettlement()),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  openModal(): void {
    this.showModal = true;
    this.isLoading = true;
    this.isSubmitting = false;
    this.schedule = [];
    this.expenses = [];
    this.generateUniqueKey();
    this.valForm.patchValue({ discount_percentage: 0 });

    forkJoin({
      schedule: this.loanService.getPaymentSchedule({ id: this.loan_id }),
      expenses: this.loanService.getAllPayableExpensesPerLoan({
        loan_id: this.loan_id,
      }),
    }).subscribe({
      next: ({ schedule, expenses }) => {
        if (!schedule.status || !expenses.status) {
          this.toastr.warning(
            schedule.err || expenses.err,
            "Unable to load settlement details",
            { positionClass: "toast-top-right", closeButton: true },
          );
          this.isLoading = false;
          return;
        }

        this.schedule = schedule.schedule ?? [];
        this.expenses = expenses.expenses ?? [];
        this.calculateSettlement();
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.toastr.error("Could not load the payment schedule.", "ERROR !!", {
          positionClass: "toast-top-right",
          closeButton: true,
        });
      },
    });
  }

  closeModal(): void {
    this.showModal = false;
    this.valForm.reset({ discount_percentage: 0, note: null });
  }

  calculateSettlement(): void {
    const discountPercentage = Number(
      this.valForm.get("discount_percentage")?.value ?? 0,
    );
    const due = this.schedule.reduce(
      (total, item) =>
        total +
        Math.max(
          0,
          this.roundMoney(
            Number(item.installment || 0) -
              Number(item.installment_paid || 0),
          ),
        ),
      0,
    );
    const futureInterest = this.schedule.reduce((total, item) => {
      const remaining = this.roundMoney(
        Number(item.installment || 0) - Number(item.installment_paid || 0),
      );
      if (remaining <= 0 || !this.isFuturePayment(item.payment_date)) {
        return total;
      }
      return total + Math.max(0, Number(item.interest || 0));
    }, 0);
    const fineDue = this.schedule.reduce(
      (total, item) =>
        total +
        Math.max(0, Number(item.fine || 0) - Number(item.fine_paid || 0)),
      0,
    );
    const expensesDue = this.expenses.reduce(
      (total, item) => total + Number(item.amount || 0),
      0,
    );
    const roundedFutureInterest = this.roundMoney(futureInterest);
    const discountAmount = this.schedule.reduce((total, item) => {
      const remaining = this.roundMoney(
        Number(item.installment || 0) - Number(item.installment_paid || 0),
      );
      if (remaining <= 0 || !this.isFuturePayment(item.payment_date)) {
        return total;
      }
      const interest = Math.max(0, Number(item.interest || 0));
      const itemDiscount = Math.min(
        interest,
        remaining,
        this.roundMoney((interest * discountPercentage) / 100),
      );
      return total + itemDiscount;
    }, 0);

    const roundedDue = this.roundMoney(due);
    const roundedFineDue = this.roundMoney(fineDue);
    const roundedExpensesDue = this.roundMoney(expensesDue);
    const roundedDiscount = this.roundMoney(discountAmount);
    this.valForm.patchValue(
      {
        installment_due: roundedDue,
        fine_due: roundedFineDue,
        expenses_due: roundedExpensesDue,
        future_interest: roundedFutureInterest,
        discount_amount: roundedDiscount,
        settlement_amount: this.roundMoney(
          roundedDue - roundedDiscount + roundedFineDue + roundedExpensesDue,
        ),
      },
      { emitEvent: false },
    );
  }

  submitForm(): void {
    Object.values(this.valForm.controls).forEach((control) => {
      control.markAsTouched();
    });

    const settlementAmount = Number(
      this.valForm.get("settlement_amount")?.value || 0,
    );
    if (
      this.valForm.invalid ||
      this.isLoading ||
      this.isSubmitting ||
      settlementAmount <= 0
    ) {
      return;
    }

    const discountPercentage = Number(
      this.valForm.get("discount_percentage")?.value,
    );
    const payment = {
      loan_id: this.loan_id,
      uniquekey: this.uniqueid,
      ins_amount:
        Number(this.valForm.get("installment_due")?.value || 0) -
        Number(this.valForm.get("discount_amount")?.value || 0),
      fine_amount: Number(this.valForm.get("fine_due")?.value || 0),
      permanently_removed_fine: 0,
      selected_expenses: this.expenses,
      note: this.valForm.get("note")?.value,
      early_settlement: true,
      early_settlement_discount_percentage: discountPercentage,
    };

    swal
      .fire({
        title: `Confirm early settlement of LKR ${settlementAmount.toFixed(2)}?`,
        text: `${discountPercentage}% of future interest will be discounted. Outstanding fines and payable expenses are included.`,
        icon: "question",
        showCancelButton: true,
        confirmButtonColor: "#28a745",
        cancelButtonColor: "#d33",
        confirmButtonText: "Yes, settle loan",
        cancelButtonText: "Cancel",
      })
      .then((result) => {
        if (!result.isConfirmed) {
          return;
        }

        this.isSubmitting = true;
        this.paymentService.createPayment(payment).subscribe({
          next: (data) => {
            this.isSubmitting = false;
            if (data.status) {
              this.parentFun.emit();
              this.closeModal();
              swal.fire({
                title: "Success!",
                text: "Early settlement payment has been recorded.",
                icon: "success",
                confirmButtonColor: "#28a745",
              });
              return;
            }

            this.toastr.warning(data.err, "ERROR !!", {
              positionClass: "toast-top-right",
              closeButton: true,
            });
            this.generateUniqueKey();
          },
          error: () => {
            this.isSubmitting = false;
            this.generateUniqueKey();
            this.toastr.error("Could not create the payment.", "API ERROR", {
              positionClass: "toast-top-right",
              closeButton: true,
            });
          },
        });
      });
  }

  isFuturePayment(paymentDate: string | Date): boolean {
    const paymentDay = new Date(paymentDate);
    if (Number.isNaN(paymentDay.getTime())) {
      return false;
    }
    paymentDay.setHours(0, 0, 0, 0);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return paymentDay > today;
  }

  private roundMoney(amount: number): number {
    return Number(amount.toFixed(2));
  }

  private generateUniqueKey(): void {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2);
    this.uniqueid = `${timestamp}${random}`;
  }
}
