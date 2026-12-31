// This is the UI and server allowlist. PostgreSQL independently checks each operation.
const actions = {
  read: "odra",
  patient: "or",
  visit: "d",
  prescription: "d",
  expense: "oa",
  voidExpense: "oa",
  receipt: "oa",
  preference: "oa",
  item: "oa",
  stock: "oa",
};
export const can = (role, action) =>
  Object.hasOwn(actions, action) &&
  ["owner", "doctor", "receptionist", "accountant"].includes(role) &&
  actions[action].includes(role[0]);
