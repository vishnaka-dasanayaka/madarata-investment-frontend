import { Component, OnInit } from "@angular/core";
import { SettingsService } from "../../../core/_services/settings.service";
import swal from "sweetalert2";

interface CompanyDetails {
  companyName: string;
  registrationNumber: string;
  taxNumber: string;
  phone: string;
  email: string;
  website: string;
  address: string;
}

const emptyCompanyDetails = (): CompanyDetails => ({
  companyName: "",
  registrationNumber: "",
  taxNumber: "",
  phone: "",
  email: "",
  website: "",
  address: "",
});

@Component({
  selector: "app-company-details",
  standalone: false,
  templateUrl: "./company-details.component.html",
})
export class CompanyDetailsComponent implements OnInit {
  companyDetails = emptyCompanyDetails();
  private savedCompanyDetails = emptyCompanyDetails();
  isLoading = true;
  loadFailed = false;
  isEditing = false;
  isSaving = false;
  statusMessage = "";
  statusType: "success" | "error" | "" = "";

  constructor(private settingsService: SettingsService) {}

  ngOnInit(): void {
    this.loadCompanyDetails();
  }

  loadCompanyDetails(): void {
    this.isLoading = true;
    this.statusMessage = "";

    this.settingsService.getCompanyDetails().subscribe({
      next: (response) => {
        if (!response.status) {
          this.statusMessage =
            response.err || "Unable to load company details.";
          this.statusType = "error";
          this.loadFailed = true;
        } else {
          this.companyDetails = {
            ...emptyCompanyDetails(),
            ...response.companyDetails,
          };
          this.savedCompanyDetails = { ...this.companyDetails };
          this.loadFailed = false;
        }
        this.isLoading = false;
      },
      error: () => {
        this.statusMessage = "Unable to load company details.";
        this.statusType = "error";
        this.loadFailed = true;
        this.isLoading = false;
      },
    });
  }

  startEditing(): void {
    this.statusMessage = "";
    this.statusType = "";
    this.companyDetails = { ...this.savedCompanyDetails };
    this.isEditing = true;
  }

  cancelEditing(): void {
    this.companyDetails = { ...this.savedCompanyDetails };
    this.isEditing = false;
    this.statusMessage = "";
    this.statusType = "";
  }

  saveCompanyDetails(): void {
    this.isSaving = true;
    this.statusMessage = "";
    this.statusType = "";

    this.settingsService.updateCompanyDetails(this.companyDetails).subscribe({
      next: (response) => {
        if (!response.status) {
          this.statusMessage =
            response.err || "Unable to save company details.";
          this.statusType = "error";
        } else {
          this.savedCompanyDetails = { ...this.companyDetails };
          this.isEditing = false;
          swal.fire({
            title: "Success!",
            text: "Company details saved successfully.",
            icon: "success",
            confirmButtonColor: "#28a745",
          });
        }
        this.isSaving = false;
      },
      error: () => {
        this.statusMessage = "Unable to save company details.";
        this.statusType = "error";
        this.isSaving = false;
      },
    });
  }
}
