const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

/**
 * RulesEngine - Evaluates configurable business rules against input data.
 * 
 * Supports rule types:
 *  - mandatory: checks required fields are present and non-empty
 *  - threshold: checks a field against a numeric threshold with operator
 *  - conditional: multi-branch evaluation with if/else chains
 *  - computed: expression-based evaluation across multiple fields
 *  - pattern: regex pattern matching on string fields
 *  - mandatory-boolean: checks a boolean field equals expected value
 *  - blocklist: checks field value is not in a blocked list
 */
class RulesEngine {
  constructor(configDir) {
    this.configDir = configDir || path.join(__dirname, '../../config/rules');
    this.rulesCache = new Map();
    this._loadAllRules();
  }

  /**
   * Load all rule files from config directory
   */
  _loadAllRules() {
    const rulesDir = this.configDir;
    if (!fs.existsSync(rulesDir)) return;

    const files = fs.readdirSync(rulesDir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(rulesDir, file), 'utf8');
      const parsed = yaml.load(content);
      if (parsed && parsed.rules) {
        for (const rule of parsed.rules) {
          this.rulesCache.set(rule.id, rule);
        }
      }
    }
  }

  /**
   * Reload rules from disk (supports config changes without restart)
   */
  reloadRules() {
    this.rulesCache.clear();
    this._loadAllRules();
  }

  /**
   * Get a rule definition by ID
   */
  getRule(ruleId) {
    return this.rulesCache.get(ruleId);
  }

  /**
   * Get all loaded rules
   */
  getAllRules() {
    return Array.from(this.rulesCache.values());
  }

  /**
   * Evaluate a set of rules against input data.
   * Returns detailed results for each rule including pass/fail, reasoning, and data references.
   * 
   * @param {string[]} ruleIds - Array of rule IDs to evaluate
   * @param {object} inputData - The input data to evaluate against
   * @returns {object} { passed: boolean, results: Array<RuleResult>, summary: string }
   */
  evaluate(ruleIds, inputData) {
    const results = [];
    let allPassed = true;

    for (const ruleId of ruleIds) {
      const rule = this.rulesCache.get(ruleId);
      if (!rule) {
        const result = {
          ruleId,
          ruleName: 'Unknown Rule',
          passed: false,
          reason: `Rule '${ruleId}' not found in configuration`,
          dataRefs: {},
          timestamp: new Date().toISOString()
        };
        results.push(result);
        allPassed = false;
        continue;
      }

      const result = this._evaluateRule(rule, inputData);
      results.push(result);
      if (!result.passed) {
        allPassed = false;
      }
    }

    return {
      passed: allPassed,
      results,
      summary: allPassed
        ? 'All rules passed successfully'
        : `${results.filter(r => !r.passed).length} of ${results.length} rules failed`
    };
  }

  /**
   * Evaluate a single rule against input data
   */
  _evaluateRule(rule, inputData) {
    const baseResult = {
      ruleId: rule.id,
      ruleName: rule.name,
      ruleType: rule.type,
      description: rule.description,
      timestamp: new Date().toISOString()
    };

    try {
      switch (rule.type) {
        case 'mandatory':
          return { ...baseResult, ...this._evaluateMandatory(rule, inputData) };
        case 'threshold':
          return { ...baseResult, ...this._evaluateThreshold(rule, inputData) };
        case 'conditional':
          return { ...baseResult, ...this._evaluateConditional(rule, inputData) };
        case 'computed':
          return { ...baseResult, ...this._evaluateComputed(rule, inputData) };
        case 'pattern':
          return { ...baseResult, ...this._evaluatePattern(rule, inputData) };
        case 'mandatory-boolean':
          return { ...baseResult, ...this._evaluateMandatoryBoolean(rule, inputData) };
        case 'blocklist':
          return { ...baseResult, ...this._evaluateBlocklist(rule, inputData) };
        default:
          return {
            ...baseResult,
            passed: false,
            reason: `Unknown rule type: ${rule.type}`,
            dataRefs: {}
          };
      }
    } catch (error) {
      return {
        ...baseResult,
        passed: false,
        reason: `Rule evaluation error: ${error.message}`,
        dataRefs: {},
        error: error.message
      };
    }
  }

  /**
   * Mandatory field check — ensures all specified fields are present and non-empty
   */
  _evaluateMandatory(rule, inputData) {
    const missingFields = [];
    const dataRefs = {};

    for (const field of rule.fields) {
      const value = inputData[field];
      dataRefs[field] = value;
      if (value === undefined || value === null || value === '') {
        missingFields.push(field);
      }
    }

    if (missingFields.length > 0) {
      return {
        passed: false,
        reason: `Missing required fields: ${missingFields.join(', ')}`,
        dataRefs
      };
    }

    return {
      passed: true,
      reason: 'All mandatory fields are present',
      dataRefs
    };
  }

  /**
   * Threshold check — compares a field value against a numeric threshold
   */
  _evaluateThreshold(rule, inputData) {
    const value = inputData[rule.field];
    const dataRefs = { [rule.field]: value, threshold: rule.value, operator: rule.operator };

    if (value === undefined || value === null) {
      return {
        passed: false,
        reason: `Field '${rule.field}' is missing`,
        dataRefs
      };
    }

    const passed = this._compareValues(value, rule.operator, rule.value);
    return {
      passed,
      reason: passed
        ? `${rule.field} (${value}) ${rule.operator} ${rule.value} — check passed`
        : rule.message || `${rule.field} (${value}) does not satisfy ${rule.operator} ${rule.value}`,
      dataRefs
    };
  }

  /**
   * Conditional evaluation — if/else chain with branching
   */
  _evaluateConditional(rule, inputData) {
    const dataRefs = {};

    for (const condition of rule.conditions) {
      if (condition.if) {
        const field = condition.if.field;
        const value = inputData[field];
        dataRefs[field] = value;

        const matches = this._compareValues(value, condition.if.operator, condition.if.value);
        if (matches) {
          // If there's a 'then' clause, evaluate it too
          if (condition.then) {
            const thenField = condition.then.field;
            const thenValue = inputData[thenField];
            dataRefs[thenField] = thenValue;
            const thenMatches = this._compareValues(thenValue, condition.then.operator, condition.then.value);
            return {
              passed: thenMatches,
              result: thenMatches ? (condition.result || 'pass') : 'fail',
              reason: condition.message || `Conditional check: ${field}=${value}, then ${thenField}=${thenValue}`,
              dataRefs
            };
          }

          const result = condition.result || 'pass';
          return {
            passed: result === 'pass',
            result,
            reason: condition.message || `Condition matched: ${field} ${condition.if.operator} ${condition.if.value}`,
            dataRefs
          };
        }
      } else if (condition.else) {
        return {
          passed: condition.else.result === 'pass',
          result: condition.else.result,
          reason: condition.else.message || 'Default condition reached',
          dataRefs
        };
      }
    }

    return {
      passed: false,
      reason: 'No conditions matched',
      dataRefs
    };
  }

  /**
   * Computed rule — evaluates an expression involving multiple fields
   */
  _evaluateComputed(rule, inputData) {
    const dataRefs = {};
    for (const field of rule.fields) {
      dataRefs[field] = inputData[field];
    }

    try {
      // Build a safe evaluation by substituting field values
      let expression = rule.expression;
      for (const field of rule.fields) {
        const value = inputData[field];
        if (value === undefined || value === null) {
          return {
            passed: false,
            reason: `Field '${field}' is missing for computed evaluation`,
            dataRefs
          };
        }
        expression = expression.replace(new RegExp(`\\b${field}\\b`, 'g'), value);
      }

      // Safe evaluation using Function constructor with no global access
      const result = new Function(`"use strict"; return (${expression});`)();

      return {
        passed: Boolean(result),
        reason: result
          ? `Expression '${rule.expression}' evaluated to true`
          : rule.message || `Expression '${rule.expression}' evaluated to false`,
        dataRefs,
        computedExpression: expression,
        computedResult: result
      };
    } catch (error) {
      return {
        passed: false,
        reason: `Expression evaluation error: ${error.message}`,
        dataRefs,
        error: error.message
      };
    }
  }

  /**
   * Pattern check — validates a string field against a regex pattern
   */
  _evaluatePattern(rule, inputData) {
    const value = inputData[rule.field];
    const dataRefs = { [rule.field]: value, pattern: rule.pattern };

    if (value === undefined || value === null) {
      return {
        passed: false,
        reason: `Field '${rule.field}' is missing`,
        dataRefs
      };
    }

    const regex = new RegExp(rule.pattern);
    const passed = regex.test(String(value));

    return {
      passed,
      reason: passed
        ? `${rule.field} matches required pattern`
        : rule.message || `${rule.field} does not match pattern ${rule.pattern}`,
      dataRefs
    };
  }

  /**
   * Mandatory boolean check — ensures a boolean field matches expected value
   */
  _evaluateMandatoryBoolean(rule, inputData) {
    const value = inputData[rule.field];
    const dataRefs = { [rule.field]: value, expected: rule.expectedValue };

    const passed = value === rule.expectedValue;
    return {
      passed,
      reason: passed
        ? `${rule.field} is ${value} as required`
        : rule.message || `${rule.field} must be ${rule.expectedValue}`,
      dataRefs
    };
  }

  /**
   * Blocklist check — ensures field value is not in a blocked list
   */
  _evaluateBlocklist(rule, inputData) {
    const value = inputData[rule.field];
    const dataRefs = { [rule.field]: value, blockedValues: rule.blockedValues };

    if (value === undefined || value === null) {
      return {
        passed: false,
        reason: `Field '${rule.field}' is missing`,
        dataRefs
      };
    }

    const isBlocked = rule.blockedValues.includes(value);
    return {
      passed: !isBlocked,
      reason: isBlocked
        ? rule.message || `${rule.field} value '${value}' is blocklisted`
        : `${rule.field} value '${value}' is not blocklisted`,
      dataRefs
    };
  }

  /**
   * Compare two values using an operator string
   */
  _compareValues(value, operator, target) {
    switch (operator) {
      case '>=': return value >= target;
      case '<=': return value <= target;
      case '>': return value > target;
      case '<': return value < target;
      case '==': return value == target;
      case '===': return value === target;
      case '!=': return value != target;
      case '!==': return value !== target;
      default: return false;
    }
  }
}

module.exports = RulesEngine;
