import type { ResourceVmInfo } from "../shared/types";

export const MAX_FAILED_LOGINS_PER_VM = 2;

export class VirtualMachineManager {
  private vms = new Map<string, ResourceVmInfo>();

  syncFromResources(resources: ResourceVmInfo[], activeVmName: string): void {
    for (const vm of resources) {
      const key = vm.name.toLowerCase();
      const prev = this.vms.get(key);
      this.vms.set(key, {
        ...vm,
        isActive: vm.name.toLowerCase() === activeVmName.toLowerCase() || vm.isActive,
        loginState: prev?.loginState ?? vm.loginState ?? "unknown",
        failedLoginAttempts: prev?.failedLoginAttempts ?? 0,
      });
    }
  }

  getAll(): ResourceVmInfo[] {
    return Array.from(this.vms.values());
  }

  getVm(name: string): ResourceVmInfo | undefined {
    return this.vms.get(name.toLowerCase());
  }

  updateLoginState(name: string, state: ResourceVmInfo["loginState"]): void {
    const key = name.toLowerCase();
    const vm = this.vms.get(key);
    if (!vm) return;
    vm.loginState = state;
    if (state === "logged_in") {
      vm.failedLoginAttempts = 0;
    }
  }

  recordFailedLogin(name: string): { lockedOut: boolean; attempts: number } {
    const key = name.toLowerCase();
    const vm = this.vms.get(key);
    if (!vm) {
      return { lockedOut: false, attempts: 1 };
    }
    vm.failedLoginAttempts = (vm.failedLoginAttempts ?? 0) + 1;
    const lockedOut = vm.failedLoginAttempts >= MAX_FAILED_LOGINS_PER_VM;
    if (lockedOut) {
      vm.loginState = "locked";
    }
    return { lockedOut, attempts: vm.failedLoginAttempts };
  }

  canAttemptLogin(name: string): { allowed: boolean; reason?: string } {
    const vm = this.getVm(name);
    if (!vm) return { allowed: true };
    if ((vm.failedLoginAttempts ?? 0) >= MAX_FAILED_LOGINS_PER_VM) {
      return {
        allowed: false,
        reason: `Login halted for ${vm.name} after ${vm.failedLoginAttempts} failed attempts to prevent account lockout.`,
      };
    }
    return { allowed: true };
  }
}
