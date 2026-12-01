export const MAX_RULE_GROUP_DEPTH = 4;

export function createEmptyGroup(logic = "AND", groupId) {
  return {
    group_id: groupId || `group_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    logic: String(logic || "AND").toUpperCase() === "OR" ? "OR" : "AND",
    rules: [],
    groups: [],
  };
}

export function updateGroupLogic(group, targetGroupId, nextLogic) {
  const normalizedLogic = String(nextLogic || "").trim().toUpperCase();
  if (normalizedLogic !== "AND" && normalizedLogic !== "OR") return group;
  if (!group) return group;
  if (group.group_id === targetGroupId) {
    return { ...group, logic: normalizedLogic };
  }
  return {
    ...group,
    groups: (group.groups || []).map((g) => updateGroupLogic(g, targetGroupId, normalizedLogic)),
  };
}

export function addRuleToGroup(group, targetGroupId, newRule) {
  if (!group) return group;
  if (group.group_id === targetGroupId) {
    return { ...group, rules: [...(group.rules || []), newRule] };
  }
  return {
    ...group,
    groups: (group.groups || []).map((g) => addRuleToGroup(g, targetGroupId, newRule)),
  };
}

export function removeRuleFromGroup(group, targetRuleId) {
  if (!group) return group;
  return {
    ...group,
    rules: (group.rules || []).filter((r) => r.rule_id !== targetRuleId),
    groups: (group.groups || []).map((g) => removeRuleFromGroup(g, targetRuleId)),
  };
}

export function addChildGroup(group, parentGroupId, logic = "OR", depth = 1) {
  if (!group || depth >= MAX_RULE_GROUP_DEPTH) return group;
  if (group.group_id === parentGroupId) {
    return {
      ...group,
      groups: [...(group.groups || []), createEmptyGroup(logic)],
    };
  }
  return {
    ...group,
    groups: (group.groups || []).map((g) => addChildGroup(g, parentGroupId, logic, depth + 1)),
  };
}

export function removeChildGroup(group, targetGroupId) {
  if (!group) return group;
  return {
    ...group,
    groups: (group.groups || [])
      .filter((g) => g.group_id !== targetGroupId)
      .map((g) => removeChildGroup(g, targetGroupId)),
  };
}

export function collectGroupOptions(group, depth = 1, out = []) {
  if (!group) return out;
  out.push({
    group_id: group.group_id,
    logic: group.logic || "AND",
    depth,
    label: `${"— ".repeat(depth - 1)}${group.group_id === "root" ? "Root" : group.group_id} (${group.logic || "AND"})`,
  });
  for (const child of group.groups || []) {
    collectGroupOptions(child, depth + 1, out);
  }
  return out;
}

export function validateRuleTreeClient(group, depth = 1) {
  if (!group || typeof group !== "object") {
    return "Invalid rule group.";
  }
  if (depth > MAX_RULE_GROUP_DEPTH) {
    return `Rule group nesting cannot exceed ${MAX_RULE_GROUP_DEPTH} levels.`;
  }
  const logic = String(group.logic || "").trim().toUpperCase();
  if (logic !== "AND" && logic !== "OR") {
    return "Group logical operator must be AND or OR.";
  }
  const rules = Array.isArray(group.rules) ? group.rules : [];
  const groups = Array.isArray(group.groups) ? group.groups : [];
  if (depth > 1 && rules.length === 0 && groups.length === 0) {
    return "Nested rule groups cannot be empty.";
  }
  for (const child of groups) {
    const err = validateRuleTreeClient(child, depth + 1);
    if (err) return err;
  }
  return null;
}

export function formatRuleSummary(r) {
  if (!r) return "";
  if (Array.isArray(r.value)) {
    if (r.rule_type === "PERCENTAGE") {
      return `${r.rule_type} ${r.operator} ${r.value[0]}% – ${r.value[1]}%`;
    }
    return `${r.rule_type} ${r.operator} [${r.value.join(", ")}]`;
  }
  if (r.rule_type === "PERCENTAGE") {
    return `${r.rule_type} ${r.operator} ${r.value}%`;
  }
  return `${r.rule_type} ${r.operator} ${String(r.value)}`;
}
