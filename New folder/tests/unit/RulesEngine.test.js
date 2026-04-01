const RulesEngine = require('../../src/engine/RulesEngine');
const path = require('path');

describe('RulesEngine', () => {
    let engine;

    beforeAll(() => {
        engine = new RulesEngine(path.join(__dirname, '../../config/rules'));
    });

    test('Loads rules correctly', () => {
        const rules = engine.getAllRules();
        expect(rules.length).toBeGreaterThan(0);
        
        const rule = engine.getRule('income-threshold');
        expect(rule).toBeDefined();
        expect(rule.type).toBe('threshold');
    });

    test('Evaluates mandatory fields', () => {
        const inputData = { 
            applicantName: 'Test', 
            income: 30000, 
            creditScore: 700, 
            loanAmount: 10000 
        };
        
        const result = engine.evaluate(['mandatory-fields-loan'], inputData);
        expect(result.passed).toBe(true);

        const failingData = { applicantName: 'Test' };
        const failResult = engine.evaluate(['mandatory-fields-loan'], failingData);
        expect(failResult.passed).toBe(false);
        expect(failResult.results[0].reason).toContain('Missing required fields: income');
    });

    test('Evaluates threshold rule', () => {
        const passData = { income: 30000 };
        const passResult = engine.evaluate(['income-threshold'], passData);
        expect(passResult.passed).toBe(true);

        const failData = { income: 20000 };
        const failResult = engine.evaluate(['income-threshold'], failData);
        expect(failResult.passed).toBe(false);
    });

    test('Evaluates conditional rule', () => {
        // >= 700 passes
        expect(engine.evaluate(['credit-score-check'], { creditScore: 750 }).passed).toBe(true);
        // >= 550 passes but gives warning
        expect(engine.evaluate(['credit-score-check'], { creditScore: 600 }).passed).toBe(true);
        // < 550 fails
        expect(engine.evaluate(['credit-score-check'], { creditScore: 500 }).passed).toBe(false);
    });

    test('Evaluates computed rule', () => {
        // Loan <= Income * 5
        expect(engine.evaluate(['debt-to-income-ratio'], { loanAmount: 100000, income: 25000 }).passed).toBe(true);
        expect(engine.evaluate(['debt-to-income-ratio'], { loanAmount: 150000, income: 25000 }).passed).toBe(false);
    });

    test('Evaluating unknown rule', () => {
        const result = engine.evaluate(['does-not-exist'], {});
        expect(result.passed).toBe(false);
        expect(result.results[0].reason).toContain('not found');
    });
});
