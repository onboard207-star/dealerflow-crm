import { describe, expect, it } from "vitest";
import { approveDeal, beginRepeatPurchase, canScheduleAppointment, checkInShowroom, completeDelivery, createSyntheticSalesWorkflow, getSyntheticCustomer, recordRetentionTouch, recordServiceVisit, recordSyntheticCommunication, requestApproval, scheduleAppointment, setDealTerms, setVehicleInterest, syntheticCustomers, chronologicalSalesHistory } from "./sales-workflow";

describe("consolidated synthetic sales acceptance", () => {
  it("provides independent internet, returning-trade and restricted-consent customers", () => {
    expect(syntheticCustomers).toHaveLength(3);
    expect(getSyntheticCustomer("cus_internet").scenario).toBe("internet-lead");
    expect(getSyntheticCustomer("cus_returning").scenario).toBe("returning-trade");
    expect(getSyntheticCustomer("cus_restricted").communication.email).toBe(false);
  });

  it("prevents appointment conflicts and duplicate delivery effects", () => {
    let state = createSyntheticSalesWorkflow();
    state = scheduleAppointment(state, "Tomorrow 10:30");
    expect(canScheduleAppointment(state, "Tomorrow 10:30")).toBe(false);
    state = checkInShowroom(state);
    state = setDealTerms(state, "$31,000 finance");
    state = approveDeal(requestApproval(state));
    state = completeDelivery(state);
    state = completeDelivery(state);
    expect(state.counters.showroomVisits).toBe(1);
    expect(state.counters.deliveries).toBe(1);
    expect(state.events.filter((event) => event.type === "delivery")).toHaveLength(1);
  });

  it("completes an end-to-end lifecycle with one canonical identity and idempotent enrollment", () => {
    let state = createSyntheticSalesWorkflow("cus_internet");
    state = recordSyntheticCommunication(state, "text", "lead-follow-up");
    state = scheduleAppointment(state, "Tomorrow 10:30");
    state = checkInShowroom(state);
    state = setVehicleInterest(state, "veh_crv_touring", "2026 Honda CR-V Hybrid Touring");
    state = setDealTerms(state, "$31,000 finance", { vehicleId: "veh_crv_touring", dealType: "finance" });
    state = approveDeal(requestApproval(state));
    state = completeDelivery(state);
    const enrollmentKey = state.mastermindEnrollment?.idempotencyKey;
    state = completeDelivery(state);
    state = recordServiceVisit(state, "service-1");
    state = recordRetentionTouch(state, "retention-1");
    state = beginRepeatPurchase(state, "veh_civic_hybrid", "finance");
    expect(state.customerId).toBe("cus_internet");
    expect(state.ownershipHistory).toHaveLength(1);
    expect(state.mastermindEnrollment?.idempotencyKey).toBe(enrollmentKey);
    expect(state.events.filter((event) => event.type === "mastermind-enrollment")).toHaveLength(1);
    expect(state.events.filter((event) => event.type === "delivery")).toHaveLength(1);
    expect(chronologicalSalesHistory(state)[0]?.type).toBe("lead");
    expect(chronologicalSalesHistory(state).some((event) => event.type === "service")).toBe(true);
    expect(chronologicalSalesHistory(state).some((event) => event.type === "retention")).toBe(true);
    expect(chronologicalSalesHistory(state).some((event) => event.type === "repurchase")).toBe(true);
  });

  it("enforces restricted-consent boundaries in the synthetic journey", () => {
    const state = createSyntheticSalesWorkflow("cus_restricted");
    expect(() => recordSyntheticCommunication(state, "email", "blocked-email")).toThrow("not consented");
    expect(() => recordSyntheticCommunication(state, "phone", "blocked-call")).toThrow("not consented");
    expect(state.counters.messages).toBe(0);
  });
});
