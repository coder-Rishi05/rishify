import { parse, type Node } from 'acorn';

type AnyNode = Node & Record<string, unknown>;

const UNINITIALIZED = Symbol('uninitialized');

class ReturnSignal {
  public readonly value: unknown;
  constructor(value: unknown) {
    this.value = value;
  }
}

class BreakSignal {
  public readonly label?: string;
  constructor(label?: string) {
    this.label = label;
  }
}

class ContinueSignal {
  public readonly label?: string;
  constructor(label?: string) {
    this.label = label;
  }
}

class Scope {
  public readonly vars = new Map<string, unknown>();
  public readonly parent: Scope | null;
  public readonly isFunctionScope: boolean;

  constructor(parent: Scope | null, isFunctionScope: boolean) {
    this.parent = parent;
    this.isFunctionScope = isFunctionScope;
  }

  public findVarScope(): Scope {
    let cur: Scope = this;
    while (!cur.isFunctionScope && cur.parent) {
      cur = cur.parent;
    }
    return cur;
  }

  public hasOwn(name: string): boolean {
    return this.vars.has(name);
  }

  public define(name: string, value: unknown): void {
    this.vars.set(name, value);
  }

  public get(name: string): unknown {
    let cur: Scope | null = this;
    while (cur) {
      if (cur.vars.has(name)) {
        const val = cur.vars.get(name);
        if (val === UNINITIALIZED) {
          throw new ReferenceError(`Cannot access '${name}' before initialization`);
        }
        return val;
      }
      cur = cur.parent;
    }
    return undefined;
  }

  public exists(name: string): boolean {
    let cur: Scope | null = this;
    while (cur) {
      if (cur.vars.has(name)) return true;
      cur = cur.parent;
    }
    return false;
  }

  public set(name: string, value: unknown): unknown {
    let cur: Scope | null = this;
    while (cur) {
      if (cur.vars.has(name)) {
        cur.vars.set(name, value);
        return value;
      }
      cur = cur.parent;
    }
    // Non-strict fallback: assign to root function/global scope
    const root = this.findRoot();
    root.vars.set(name, value);
    return value;
  }

  private findRoot(): Scope {
    let cur: Scope = this;
    while (cur.parent) cur = cur.parent;
    return cur;
  }
}

function createGlobalScope(env: Record<string, unknown>): Scope {
  const root = new Scope(null, true);
  const globals: Record<string, unknown> = {
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    Date,
    RegExp,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    ReferenceError,
    JSON,
    URL,
    URLSearchParams,
    Uint8Array,
    Int8Array,
    Uint16Array,
    Int16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    Float64Array,
    ArrayBuffer,
    DataView,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Symbol,
    Reflect,
    Proxy,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    atob,
    btoa,
    console,
    Infinity,
    NaN,
    undefined,
    globalThis: undefined, // overridden cleanly below
  };

  for (const [k, v] of Object.entries(globals)) {
    root.define(k, v);
  }
  for (const [k, v] of Object.entries(env)) {
    root.define(k, v);
  }
  root.define('globalThis', globalThis);
  return root;
}

const astCache = new Map<string, AnyNode>();
const hoistCache = new WeakMap<AnyNode, { varNames: string[]; funcDecls: AnyNode[]; blockLetNames: string[] }>();
const processFnCache = new Map<string, (...args: unknown[]) => unknown>();

function parseProgram(source: string): AnyNode {
  const cached = astCache.get(source);
  if (cached) return cached;

  const ast = parse(source, {
    ecmaVersion: 2022,
    allowReturnOutsideFunction: true,
  }) as unknown as AnyNode;

  if (astCache.size >= 8) {
    const firstKey = astCache.keys().next().value;
    if (firstKey !== undefined) astCache.delete(firstKey);
  }
  astCache.set(source, ast);
  return ast;
}

class Interpreter {
  private steps = 0;

  public evaluate(source: string, env: Record<string, unknown> = {}): unknown {
    this.steps = 0;

    // Fast path: when youtubei.js runs `<shared player + process fn>\nreturn process("n", "sp", "s");`,
    // evaluate the shared setup once and reuse the live `process` closure across deciphers.
    const markerIdx = source.lastIndexOf('\nreturn process(');
    if (markerIdx > 0 && Object.keys(env).length > 0) {
      const prefix = source.slice(0, markerIdx);
      let processFn = processFnCache.get(prefix);
      if (!processFn) {
        const setupAst = parseProgram(prefix);
        const setupScope = createGlobalScope({});
        const setupBody = setupAst.body as AnyNode[];
        this.hoistDeclarations(setupBody, setupScope);
        for (const stmt of setupBody) {
          this.execStatement(stmt, setupScope);
        }
        const candidate = setupScope.get('process');
        if (typeof candidate === 'function') {
          if (processFnCache.size >= 4) {
            const firstKey = processFnCache.keys().next().value;
            if (firstKey !== undefined) processFnCache.delete(firstKey);
          }
          processFnCache.set(prefix, candidate as (...args: unknown[]) => unknown);
          processFn = candidate as (...args: unknown[]) => unknown;
        }
      }
      if (processFn) {
        const nVal = typeof env.n === 'string' ? env.n : '';
        const spVal = typeof env.sp === 'string' ? env.sp : '';
        const sigVal = typeof env.sig === 'string' ? env.sig : '';
        return processFn(nVal, spVal, sigVal);
      }
    }

    const program = parseProgram(source);
    const rootScope = createGlobalScope(env);
    const body = program.body as AnyNode[];
    this.hoistDeclarations(body, rootScope);

    for (const stmt of body) {
      const res = this.execStatement(stmt, rootScope);
      if (res instanceof ReturnSignal) {
        return res.value;
      }
    }
    return undefined;
  }

  private hoistDeclarations(stmts: AnyNode[], scope: Scope, cacheKeyNode?: AnyNode): void {
    const varScope = scope.findVarScope();
    if (cacheKeyNode && hoistCache.has(cacheKeyNode)) {
      const cached = hoistCache.get(cacheKeyNode)!;
      for (const name of cached.varNames) {
        if (!varScope.hasOwn(name)) varScope.define(name, undefined);
      }
      for (const fnNode of cached.funcDecls) {
        const id = fnNode.id as AnyNode;
        varScope.define(id.name as string, this.createFunction(fnNode, scope, false));
      }
      for (const name of cached.blockLetNames) {
        scope.define(name, UNINITIALIZED);
      }
      return;
    }

    const varNames: string[] = [];
    const funcDecls: AnyNode[] = [];
    const blockLetNames: string[] = [];

    const collectPatternNames = (pattern: AnyNode | null | undefined, out: string[]) => {
      if (!pattern) return;
      switch (pattern.type) {
        case 'Identifier':
          out.push(pattern.name as string);
          return;
        case 'AssignmentPattern':
          collectPatternNames(pattern.left as AnyNode, out);
          return;
        case 'RestElement':
          collectPatternNames(pattern.argument as AnyNode, out);
          return;
        case 'ArrayPattern':
          for (const el of pattern.elements as (AnyNode | null)[]) {
            if (el) collectPatternNames(el, out);
          }
          return;
        case 'ObjectPattern':
          for (const prop of pattern.properties as AnyNode[]) {
            if (prop.type === 'RestElement') collectPatternNames(prop.argument as AnyNode, out);
            else collectPatternNames(prop.value as AnyNode, out);
          }
          return;
      }
    };

    const walkHoist = (node: AnyNode | null | undefined) => {
      if (!node || typeof node !== 'object') return;
      switch (node.type) {
        case 'FunctionDeclaration': {
          const id = node.id as AnyNode | null;
          if (id && typeof id.name === 'string') {
            funcDecls.push(node);
            varScope.define(id.name, this.createFunction(node, scope, false));
          }
          return;
        }
        case 'VariableDeclaration': {
          if (node.kind === 'var') {
            for (const decl of node.declarations as AnyNode[]) {
              collectPatternNames(decl.id as AnyNode, varNames);
              this.hoistPatternVars(decl.id as AnyNode, varScope);
            }
          }
          return;
        }
        case 'BlockStatement':
        case 'Program':
          for (const s of node.body as AnyNode[]) walkHoist(s);
          return;
        case 'IfStatement':
          walkHoist(node.consequent as AnyNode);
          walkHoist(node.alternate as AnyNode);
          return;
        case 'ForStatement':
          walkHoist(node.init as AnyNode);
          walkHoist(node.body as AnyNode);
          return;
        case 'ForInStatement':
        case 'ForOfStatement':
          walkHoist(node.left as AnyNode);
          walkHoist(node.body as AnyNode);
          return;
        case 'WhileStatement':
        case 'DoWhileStatement':
        case 'LabeledStatement':
          walkHoist(node.body as AnyNode);
          return;
        case 'TryStatement':
          walkHoist(node.block as AnyNode);
          walkHoist((node.handler as AnyNode | null)?.body as AnyNode);
          walkHoist(node.finalizer as AnyNode);
          return;
        case 'SwitchStatement':
          for (const c of node.cases as AnyNode[]) {
            for (const s of c.consequent as AnyNode[]) walkHoist(s);
          }
          return;
      }
    };

    for (const stmt of stmts) {
      walkHoist(stmt);
    }

    for (const stmt of stmts) {
      if (stmt.type === 'VariableDeclaration' && stmt.kind !== 'var') {
        for (const decl of stmt.declarations as AnyNode[]) {
          collectPatternNames(decl.id as AnyNode, blockLetNames);
          this.hoistPatternVars(decl.id as AnyNode, scope, UNINITIALIZED);
        }
      } else if (stmt.type === 'ClassDeclaration') {
        const id = stmt.id as AnyNode | null;
        if (id && typeof id.name === 'string') {
          blockLetNames.push(id.name);
          scope.define(id.name, UNINITIALIZED);
        }
      }
    }

    if (cacheKeyNode) {
      hoistCache.set(cacheKeyNode, { varNames, funcDecls, blockLetNames });
    }
  }

  private hoistPatternVars(pattern: AnyNode | null | undefined, scope: Scope, initVal: unknown = undefined): void {
    if (!pattern) return;
    switch (pattern.type) {
      case 'Identifier':
        if (!scope.hasOwn(pattern.name as string)) {
          scope.define(pattern.name as string, initVal);
        }
        return;
      case 'AssignmentPattern':
        this.hoistPatternVars(pattern.left as AnyNode, scope, initVal);
        return;
      case 'RestElement':
        this.hoistPatternVars(pattern.argument as AnyNode, scope, initVal);
        return;
      case 'ArrayPattern':
        for (const el of pattern.elements as (AnyNode | null)[]) {
          if (el) this.hoistPatternVars(el, scope, initVal);
        }
        return;
      case 'ObjectPattern':
        for (const prop of pattern.properties as AnyNode[]) {
          if (prop.type === 'RestElement') {
            this.hoistPatternVars(prop.argument as AnyNode, scope, initVal);
          } else {
            this.hoistPatternVars(prop.value as AnyNode, scope, initVal);
          }
        }
        return;
    }
  }

  private bindPattern(
    pattern: AnyNode,
    value: unknown,
    scope: Scope,
    mode: 'declare' | 'assign',
  ): void {
    switch (pattern.type) {
      case 'Identifier': {
        const name = pattern.name as string;
        if (mode === 'declare') {
          scope.define(name, value);
        } else {
          scope.set(name, value);
        }
        return;
      }
      case 'AssignmentPattern': {
        const actual = value === undefined ? this.evalExpr(pattern.right as AnyNode, scope) : value;
        this.bindPattern(pattern.left as AnyNode, actual, scope, mode);
        return;
      }
      case 'ArrayPattern': {
        const arr = Array.from(value as Iterable<unknown>);
        const elements = pattern.elements as (AnyNode | null)[];
        for (let i = 0; i < elements.length; i++) {
          const el = elements[i];
          if (!el) continue;
          if (el.type === 'RestElement') {
            this.bindPattern(el.argument as AnyNode, arr.slice(i), scope, mode);
            break;
          }
          this.bindPattern(el, arr[i], scope, mode);
        }
        return;
      }
      case 'ObjectPattern': {
        const obj = (value ?? {}) as Record<string, unknown>;
        const usedKeys = new Set<string>();
        for (const prop of pattern.properties as AnyNode[]) {
          if (prop.type === 'RestElement') {
            const rest: Record<string, unknown> = {};
            for (const k of Object.keys(obj)) {
              if (!usedKeys.has(k)) rest[k] = obj[k];
            }
            this.bindPattern(prop.argument as AnyNode, rest, scope, mode);
            continue;
          }
          const keyName = prop.computed
            ? String(this.evalExpr(prop.key as AnyNode, scope))
            : this.getPropertyKeyName(prop.key as AnyNode);
          usedKeys.add(keyName);
          this.bindPattern(prop.value as AnyNode, obj[keyName], scope, mode);
        }
        return;
      }
      default:
        throw new Error(`Unsupported pattern: ${pattern.type}`);
    }
  }

  private execBlock(stmts: AnyNode[], parentScope: Scope, blockNode?: AnyNode): unknown {
    const blockScope = new Scope(parentScope, false);
    this.hoistDeclarations(stmts, blockScope, blockNode);
    for (const stmt of stmts) {
      const res = this.execStatement(stmt, blockScope);
      if (res instanceof ReturnSignal || res instanceof BreakSignal || res instanceof ContinueSignal) {
        return res;
      }
    }
    return undefined;
  }

  private execStatement(node: AnyNode, scope: Scope, activeLabel?: string): unknown {
    this.steps += 1;
    if (this.steps > 1_000_000) {
      throw new Error(`Interpreter step limit exceeded at ${node.type} (pos ${node.start ?? 0})`);
    }
    switch (node.type) {
      case 'EmptyStatement':
        return undefined;

      case 'ExpressionStatement':
        this.evalExpr(node.expression as AnyNode, scope);
        return undefined;

      case 'BlockStatement':
        return this.execBlock(node.body as AnyNode[], scope, node);

      case 'VariableDeclaration': {
        const targetScope = node.kind === 'var' ? scope.findVarScope() : scope;
        for (const decl of node.declarations as AnyNode[]) {
          const val = decl.init ? this.evalExpr(decl.init as AnyNode, scope) : undefined;
          if (decl.init || node.kind !== 'var') {
            this.bindPattern(decl.id as AnyNode, val, targetScope, 'declare');
          } else {
            // `var x;` without initializer must not wipe an already-assigned var
            const id = decl.id as AnyNode;
            if (id.type === 'Identifier' && !targetScope.hasOwn(id.name as string)) {
              targetScope.define(id.name as string, undefined);
            }
          }
        }
        return undefined;
      }

      case 'FunctionDeclaration':
        // Already hoisted
        return undefined;

      case 'ClassDeclaration': {
        const id = node.id as AnyNode | null;
        const ctor = this.createClass(node, scope);
        if (id && typeof id.name === 'string') {
          scope.define(id.name, ctor);
        }
        return undefined;
      }

      case 'ReturnStatement':
        return new ReturnSignal(
          node.argument ? this.evalExpr(node.argument as AnyNode, scope) : undefined,
        );

      case 'BreakStatement':
        return new BreakSignal((node.label as AnyNode | null)?.name as string | undefined);

      case 'ContinueStatement':
        return new ContinueSignal((node.label as AnyNode | null)?.name as string | undefined);

      case 'ThrowStatement':
        throw this.evalExpr(node.argument as AnyNode, scope);

      case 'IfStatement': {
        if (this.evalExpr(node.test as AnyNode, scope)) {
          return this.execStatement(node.consequent as AnyNode, scope);
        }
        if (node.alternate) {
          return this.execStatement(node.alternate as AnyNode, scope);
        }
        return undefined;
      }

      case 'LabeledStatement': {
        const label = (node.label as AnyNode).name as string;
        const body = node.body as AnyNode;
        const res = this.execStatement(body, scope, label);
        if (res instanceof BreakSignal && res.label === label) {
          return undefined;
        }
        return res;
      }

      case 'WhileStatement': {
        while (this.evalExpr(node.test as AnyNode, scope)) {
          const res = this.execStatement(node.body as AnyNode, scope);
          if (res instanceof ReturnSignal) return res;
          if (res instanceof BreakSignal) {
            if (!res.label || res.label === activeLabel) break;
            return res;
          }
          if (res instanceof ContinueSignal) {
            if (!res.label || res.label === activeLabel) continue;
            return res;
          }
        }
        return undefined;
      }

      case 'DoWhileStatement': {
        do {
          const res = this.execStatement(node.body as AnyNode, scope);
          if (res instanceof ReturnSignal) return res;
          if (res instanceof BreakSignal) {
            if (!res.label || res.label === activeLabel) break;
            return res;
          }
          if (res instanceof ContinueSignal) {
            if (!res.label || res.label === activeLabel) continue;
            return res;
          }
        } while (this.evalExpr(node.test as AnyNode, scope));
        return undefined;
      }

      case 'ForStatement': {
        const loopScope = new Scope(scope, false);
        const init = node.init as AnyNode | null;
        if (init) {
          if (init.type === 'VariableDeclaration') {
            this.execStatement(init, loopScope);
          } else {
            this.evalExpr(init, loopScope);
          }
        }

        while (!node.test || this.evalExpr(node.test as AnyNode, loopScope)) {
          const res = this.execStatement(node.body as AnyNode, loopScope);
          if (res instanceof ReturnSignal) return res;
          if (res instanceof BreakSignal) {
            if (!res.label || res.label === activeLabel) break;
            return res;
          }
          if (res instanceof ContinueSignal) {
            if (res.label && res.label !== activeLabel) return res;
          }
          if (node.update) {
            this.evalExpr(node.update as AnyNode, loopScope);
          }
        }
        return undefined;
      }

      case 'ForInStatement': {
        const obj = this.evalExpr(node.right as AnyNode, scope);
        if (obj === null || obj === undefined) return undefined;
        const left = node.left as AnyNode;
        for (const key in Object(obj)) {
          const iterScope = new Scope(scope, false);
          this.assignForHead(left, key, iterScope);
          const res = this.execStatement(node.body as AnyNode, iterScope);
          if (res instanceof ReturnSignal) return res;
          if (res instanceof BreakSignal) {
            if (!res.label || res.label === activeLabel) break;
            return res;
          }
          if (res instanceof ContinueSignal) {
            if (res.label && res.label !== activeLabel) return res;
          }
        }
        return undefined;
      }

      case 'ForOfStatement': {
        const iterable = this.evalExpr(node.right as AnyNode, scope) as Iterable<unknown>;
        const left = node.left as AnyNode;
        for (const item of iterable) {
          const iterScope = new Scope(scope, false);
          this.assignForHead(left, item, iterScope);
          const res = this.execStatement(node.body as AnyNode, iterScope);
          if (res instanceof ReturnSignal) return res;
          if (res instanceof BreakSignal) {
            if (!res.label || res.label === activeLabel) break;
            return res;
          }
          if (res instanceof ContinueSignal) {
            if (res.label && res.label !== activeLabel) return res;
          }
        }
        return undefined;
      }

      case 'SwitchStatement': {
        const disc = this.evalExpr(node.discriminant as AnyNode, scope);
        const switchScope = new Scope(scope, false);
        const cases = node.cases as AnyNode[];
        let matchIdx = -1;
        let defaultIdx = -1;

        for (let i = 0; i < cases.length; i++) {
          const c = cases[i];
          if (!c.test) {
            if (defaultIdx === -1) defaultIdx = i;
            continue;
          }
          if (this.evalExpr(c.test as AnyNode, switchScope) === disc) {
            matchIdx = i;
            break;
          }
        }

        const startIdx = matchIdx >= 0 ? matchIdx : defaultIdx;
        if (startIdx >= 0) {
          for (let i = startIdx; i < cases.length; i++) {
            for (const s of cases[i].consequent as AnyNode[]) {
              const res = this.execStatement(s, switchScope);
              if (res instanceof ReturnSignal || res instanceof ContinueSignal) return res;
              if (res instanceof BreakSignal) {
                if (!res.label) return undefined;
                return res;
              }
            }
          }
        }
        return undefined;
      }

      case 'TryStatement': {
        let res: unknown;
        try {
          res = this.execBlock((node.block as AnyNode).body as AnyNode[], scope);
        } catch (err) {
          const handler = node.handler as AnyNode | null;
          if (handler) {
            const catchScope = new Scope(scope, false);
            if (handler.param) {
              this.bindPattern(handler.param as AnyNode, err, catchScope, 'declare');
            }
            res = this.execBlock((handler.body as AnyNode).body as AnyNode[], catchScope);
          } else {
            if (node.finalizer) {
              this.execBlock((node.finalizer as AnyNode).body as AnyNode[], scope);
            }
            throw err;
          }
        }
        if (node.finalizer) {
          const finRes = this.execBlock((node.finalizer as AnyNode).body as AnyNode[], scope);
          if (
            finRes instanceof ReturnSignal ||
            finRes instanceof BreakSignal ||
            finRes instanceof ContinueSignal
          ) {
            return finRes;
          }
        }
        return res;
      }

      default:
        throw new Error(`Unsupported statement type: ${node.type}`);
    }
  }

  private assignForHead(left: AnyNode, value: unknown, scope: Scope): void {
    if (left.type === 'VariableDeclaration') {
      const target = left.kind === 'var' ? scope.findVarScope() : scope;
      const decl = (left.declarations as AnyNode[])[0];
      this.bindPattern(decl.id as AnyNode, value, target, 'declare');
    } else {
      this.assignTarget(left, value, scope);
    }
  }

  private getPropertyKeyName(keyNode: AnyNode): string {
    if (keyNode.type === 'Identifier') return keyNode.name as string;
    if (keyNode.type === 'Literal') return String(keyNode.value);
    throw new Error(`Unexpected property key node: ${keyNode.type}`);
  }

  private evalExprList(nodes: AnyNode[], scope: Scope): unknown[] {
    const out: unknown[] = [];
    for (const n of nodes) {
      if (n.type === 'SpreadElement') {
        const iter = this.evalExpr(n.argument as AnyNode, scope) as Iterable<unknown>;
        out.push(...iter);
      } else {
        out.push(this.evalExpr(n, scope));
      }
    }
    return out;
  }

  private evalMember(node: AnyNode, scope: Scope): { obj: unknown; key: string | number | symbol } {
    const obj = this.evalExpr(node.object as AnyNode, scope);
    const key = node.computed
      ? (this.evalExpr(node.property as AnyNode, scope) as string | number | symbol)
      : ((node.property as AnyNode).name as string);
    return { obj, key };
  }

  private evalExpr(node: AnyNode, scope: Scope): unknown {
    switch (node.type) {
      case 'Literal':
        if (node.regex) {
          const r = node.regex as { pattern: string; flags: string };
          return new RegExp(r.pattern, r.flags);
        }
        return node.value;

      case 'Identifier': {
        const name = node.name as string;
        if (name === 'undefined') return undefined;
        if (!scope.exists(name)) {
          throw new ReferenceError(`${name} is not defined`);
        }
        return scope.get(name);
      }

      case 'ThisExpression':
        return scope.get('this');

      case 'MetaProperty': {
        const meta = (node.meta as AnyNode).name;
        const prop = (node.property as AnyNode).name;
        if (meta === 'new' && prop === 'target') {
          return scope.get('__new_target__');
        }
        return undefined;
      }

      case 'ArrayExpression': {
        const out: unknown[] = [];
        for (const el of node.elements as (AnyNode | null)[]) {
          if (!el) {
            out.length += 1;
          } else if (el.type === 'SpreadElement') {
            out.push(...(this.evalExpr(el.argument as AnyNode, scope) as Iterable<unknown>));
          } else {
            out.push(this.evalExpr(el, scope));
          }
        }
        return out;
      }

      case 'ObjectExpression': {
        const obj: Record<string | symbol, unknown> = {};
        for (const prop of node.properties as AnyNode[]) {
          if (prop.type === 'SpreadElement') {
            Object.assign(obj, this.evalExpr(prop.argument as AnyNode, scope));
            continue;
          }
          const key = prop.computed
            ? (this.evalExpr(prop.key as AnyNode, scope) as string | symbol)
            : this.getPropertyKeyName(prop.key as AnyNode);
          const val = this.evalExpr(prop.value as AnyNode, scope);
          if (prop.kind === 'get' || prop.kind === 'set') {
            Object.defineProperty(obj, key, {
              [prop.kind]: val,
              enumerable: true,
              configurable: true,
            });
          } else {
            obj[key] = val;
          }
        }
        return obj;
      }

      case 'TemplateLiteral': {
        const quasis = node.quasis as AnyNode[];
        const exprs = node.expressions as AnyNode[];
        let out = '';
        for (let i = 0; i < quasis.length; i++) {
          const val = quasis[i].value as { cooked?: string; raw?: string };
          out += val.cooked ?? val.raw ?? '';
          if (i < exprs.length) {
            out += String(this.evalExpr(exprs[i], scope));
          }
        }
        return out;
      }

      case 'SequenceExpression': {
        let last: unknown;
        for (const expr of node.expressions as AnyNode[]) {
          last = this.evalExpr(expr, scope);
        }
        return last;
      }

      case 'ConditionalExpression':
        return this.evalExpr(node.test as AnyNode, scope)
          ? this.evalExpr(node.consequent as AnyNode, scope)
          : this.evalExpr(node.alternate as AnyNode, scope);

      case 'ChainExpression':
        return this.evalChain(node.expression as AnyNode, scope).value;

      case 'MemberExpression': {
        const { obj, key } = this.evalMember(node, scope);
        if (node.optional && (obj === null || obj === undefined)) {
          return undefined;
        }
        return (obj as Record<string | number | symbol, unknown>)[key];
      }

      case 'UnaryExpression': {
        const op = node.operator as string;
        const arg = node.argument as AnyNode;
        if (op === 'typeof') {
          if (arg.type === 'Identifier' && !scope.exists(arg.name as string)) {
            return 'undefined';
          }
          return typeof this.evalExpr(arg, scope);
        }
        if (op === 'delete') {
          if (arg.type === 'MemberExpression') {
            const { obj, key } = this.evalMember(arg, scope);
            return delete (obj as Record<string | number | symbol, unknown>)[key];
          }
          return true;
        }
        const val = this.evalExpr(arg, scope);
        switch (op) {
          case '!':
            return !val;
          case '+':
            return +Number(val);
          case '-':
            return -Number(val);
          case '~':
            return ~Number(val);
          case 'void':
            return undefined;
          default:
            throw new Error(`Unsupported unary op: ${op}`);
        }
      }

      case 'UpdateExpression': {
        const arg = node.argument as AnyNode;
        const delta = node.operator === '++' ? 1 : -1;
        if (arg.type === 'Identifier') {
          const name = arg.name as string;
          const prev = Number(scope.get(name));
          const next = prev + delta;
          scope.set(name, next);
          return node.prefix ? next : prev;
        }
        if (arg.type === 'MemberExpression') {
          const { obj, key } = this.evalMember(arg, scope);
          const rec = obj as Record<string | number | symbol, number>;
          const prev = Number(rec[key]);
          const next = prev + delta;
          rec[key] = next;
          return node.prefix ? next : prev;
        }
        throw new Error(`Unsupported update target: ${arg.type}`);
      }

      case 'BinaryExpression': {
        const l = this.evalExpr(node.left as AnyNode, scope) as number;
        const r = this.evalExpr(node.right as AnyNode, scope) as number;
        switch (node.operator) {
          case '+':
            return (l as unknown as string) + (r as unknown as string);
          case '-':
            return l - r;
          case '*':
            return l * r;
          case '/':
            return l / r;
          case '%':
            return l % r;
          case '**':
            return l ** r;
          case '&':
            return l & r;
          case '|':
            return l | r;
          case '^':
            return l ^ r;
          case '<<':
            return l << r;
          case '>>':
            return l >> r;
          case '>>>':
            return l >>> r;
          case '==':
            // eslint-disable-next-line eqeqeq
            return l == r;
          case '!=':
            // eslint-disable-next-line eqeqeq
            return l != r;
          case '===':
            return l === r;
          case '!==':
            return l !== r;
          case '<':
            return l < r;
          case '<=':
            return l <= r;
          case '>':
            return l > r;
          case '>=':
            return l >= r;
          case 'in':
            return (l as unknown as string) in (r as unknown as object);
          case 'instanceof':
            return (l as unknown) instanceof (r as unknown as new (...a: unknown[]) => unknown);
          default:
            throw new Error(`Unsupported binary op: ${node.operator}`);
        }
      }

      case 'LogicalExpression': {
        const left = this.evalExpr(node.left as AnyNode, scope);
        if (node.operator === '&&') return left ? this.evalExpr(node.right as AnyNode, scope) : left;
        if (node.operator === '||') return left ? left : this.evalExpr(node.right as AnyNode, scope);
        if (node.operator === '??') {
          return left !== null && left !== undefined
            ? left
            : this.evalExpr(node.right as AnyNode, scope);
        }
        throw new Error(`Unsupported logical op: ${node.operator}`);
      }

      case 'AssignmentExpression': {
        const op = node.operator as string;
        if (op === '=') {
          const val = this.evalExpr(node.right as AnyNode, scope);
          return this.assignTarget(node.left as AnyNode, val, scope);
        }

        const left = node.left as AnyNode;
        const getCur = (): unknown => {
          if (left.type === 'Identifier') return scope.get(left.name as string);
          if (left.type === 'MemberExpression') {
            const { obj, key } = this.evalMember(left, scope);
            return (obj as Record<string | number | symbol, unknown>)[key];
          }
          throw new Error(`Unsupported compound assignment target: ${left.type}`);
        };

        const cur = getCur();
        if (op === '&&=') {
          if (!cur) return cur;
          return this.assignTarget(left, this.evalExpr(node.right as AnyNode, scope), scope);
        }
        if (op === '||=') {
          if (cur) return cur;
          return this.assignTarget(left, this.evalExpr(node.right as AnyNode, scope), scope);
        }
        if (op === '??=') {
          if (cur !== null && cur !== undefined) return cur;
          return this.assignTarget(left, this.evalExpr(node.right as AnyNode, scope), scope);
        }

        const rhs = this.evalExpr(node.right as AnyNode, scope);
        const nextVal = this.applyCompoundOp(op, cur, rhs);
        return this.assignTarget(left, nextVal, scope);
      }

      case 'FunctionExpression':
        return this.createFunction(node, scope, false);

      case 'ArrowFunctionExpression':
        return this.createFunction(node, scope, true);

      case 'ClassExpression':
        return this.createClass(node, scope);

      case 'CallExpression': {
        const callee = node.callee as AnyNode;
        if (callee.type === 'Super') {
          const superCtor = scope.get('__super_ctor__') as new (...a: unknown[]) => unknown;
          const args = this.evalExprList(node.arguments as AnyNode[], scope);
          const newTarget = scope.get('__new_target__') as new (...a: unknown[]) => unknown;
          const instance = Reflect.construct(superCtor, args, newTarget);
          scope.define('this', instance);
          return instance;
        }
        return this.evalCall(node, scope).value;
      }

      case 'NewExpression': {
        const callee = this.evalExpr(node.callee as AnyNode, scope) as new (...a: unknown[]) => unknown;
        const args = this.evalExprList(node.arguments as AnyNode[], scope);
        return new callee(...args);
      }

      default:
        throw new Error(`Unsupported expression type: ${node.type}`);
    }
  }

  private evalChain(node: AnyNode, scope: Scope): { shortCircuited: boolean; value: unknown } {
    if (node.type === 'ChainExpression') {
      return this.evalChain(node.expression as AnyNode, scope);
    }

    if (node.type === 'MemberExpression') {
      const objNode = node.object as AnyNode;
      let obj: unknown;
      if (objNode.type === 'MemberExpression' || objNode.type === 'CallExpression') {
        const inner = this.evalChain(objNode, scope);
        if (inner.shortCircuited) return inner;
        obj = inner.value;
      } else {
        obj = this.evalExpr(objNode, scope);
      }

      if (node.optional && (obj === null || obj === undefined)) {
        return { shortCircuited: true, value: undefined };
      }

      const key = node.computed
        ? (this.evalExpr(node.property as AnyNode, scope) as string | number | symbol)
        : ((node.property as AnyNode).name as string);
      return {
        shortCircuited: false,
        value: (obj as Record<string | number | symbol, unknown>)[key],
      };
    }

    if (node.type === 'CallExpression') {
      return this.evalCall(node, scope);
    }

    return { shortCircuited: false, value: this.evalExpr(node, scope) };
  }

  private evalCall(node: AnyNode, scope: Scope): { shortCircuited: boolean; value: unknown } {
    const callee = node.callee as AnyNode;
    let thisArg: unknown = undefined;
    let fn: unknown;

    if (callee.type === 'MemberExpression') {
      const objNode = callee.object as AnyNode;
      let obj: unknown;
      if (objNode.type === 'MemberExpression' || objNode.type === 'CallExpression') {
        const inner = this.evalChain(objNode, scope);
        if (inner.shortCircuited) return inner;
        obj = inner.value;
      } else {
        obj = this.evalExpr(objNode, scope);
      }

      if (callee.optional && (obj === null || obj === undefined)) {
        return { shortCircuited: true, value: undefined };
      }

      const key = callee.computed
        ? (this.evalExpr(callee.property as AnyNode, scope) as string | number | symbol)
        : ((callee.property as AnyNode).name as string);
      thisArg = obj;
      fn = (obj as Record<string | number | symbol, unknown>)[key];
    } else if (callee.type === 'ChainExpression') {
      const inner = this.evalChain(callee, scope);
      if (inner.shortCircuited) return inner;
      fn = inner.value;
    } else {
      fn = this.evalExpr(callee, scope);
    }

    if (node.optional && (fn === null || fn === undefined)) {
      return { shortCircuited: true, value: undefined };
    }

    const args = this.evalExprList(node.arguments as AnyNode[], scope);
    return {
      shortCircuited: false,
      value: (fn as (...a: unknown[]) => unknown).apply(thisArg, args),
    };
  }

  private assignTarget(left: AnyNode, value: unknown, scope: Scope): unknown {
    if (left.type === 'Identifier') {
      return scope.set(left.name as string, value);
    }
    if (left.type === 'MemberExpression') {
      const { obj, key } = this.evalMember(left, scope);
      (obj as Record<string | number | symbol, unknown>)[key] = value;
      return value;
    }
    this.bindPattern(left, value, scope, 'assign');
    return value;
  }

  private applyCompoundOp(op: string, cur: unknown, rhs: unknown): unknown {
    switch (op) {
      case '+=':
        return (cur as string) + (rhs as string);
      case '-=':
        return Number(cur) - Number(rhs);
      case '*=':
        return Number(cur) * Number(rhs);
      case '/=':
        return Number(cur) / Number(rhs);
      case '%=':
        return Number(cur) % Number(rhs);
      case '**=':
        return Number(cur) ** Number(rhs);
      case '&=':
        return Number(cur) & Number(rhs);
      case '|=':
        return Number(cur) | Number(rhs);
      case '^=':
        return Number(cur) ^ Number(rhs);
      case '<<=':
        return Number(cur) << Number(rhs);
      case '>>=':
        return Number(cur) >> Number(rhs);
      case '>>>=':
        return Number(cur) >>> Number(rhs);
      default:
        throw new Error(`Unsupported assignment op: ${op}`);
    }
  }

  private createFunction(node: AnyNode, closure: Scope, isArrow: boolean): (...args: unknown[]) => unknown {
    const self = this;
    const params = node.params as AnyNode[];
    const body = node.body as AnyNode;
    const name = ((node.id as AnyNode | null)?.name as string | undefined) ?? '';

    const runBody = (thisVal: unknown, newTarget: unknown, args: unknown[]): unknown => {
      const fnScope = new Scope(closure, true);
      if (name && !isArrow) {
        fnScope.define(name, fn);
      }
      if (!isArrow) {
        fnScope.define('this', thisVal);
        fnScope.define('arguments', args);
        fnScope.define('__new_target__', newTarget);
      }

      for (let i = 0; i < params.length; i++) {
        const param = params[i];
        if (param.type === 'RestElement') {
          this.bindPattern(param.argument as AnyNode, args.slice(i), fnScope, 'declare');
          break;
        }
        this.bindPattern(param, args[i], fnScope, 'declare');
      }

      if (body.type !== 'BlockStatement') {
        return self.evalExpr(body, fnScope);
      }

      const stmts = body.body as AnyNode[];
      self.hoistDeclarations(stmts, fnScope, body);
      for (const stmt of stmts) {
        const res = self.execStatement(stmt, fnScope);
        if (res instanceof ReturnSignal) {
          return res.value;
        }
      }
      return undefined;
    };

    const fn = isArrow
      ? (...args: unknown[]) => runBody(undefined, undefined, args)
      : function (this: unknown, ...args: unknown[]) {
          return runBody(this, new.target, args);
        };

    return fn;
  }

  private createClass(node: AnyNode, closure: Scope): new (...args: unknown[]) => unknown {
    const superClass = node.superClass
      ? (this.evalExpr(node.superClass as AnyNode, closure) as (new (...a: unknown[]) => unknown) | null)
      : null;

    const classScope = new Scope(closure, false);
    const id = node.id as AnyNode | null;
    if (superClass) {
      classScope.define('__super_ctor__', superClass);
    }

    const body = (node.body as AnyNode).body as AnyNode[];
    const ctorMethod = body.find((m) => m.kind === 'constructor');
    const self = this;

    const ClassCtor = function (this: unknown, ...args: unknown[]) {
      const target = new.target ?? ClassCtor;
      if (!ctorMethod) {
        if (superClass) {
          return Reflect.construct(superClass, args, target);
        }
        return this;
      }

      const fnNode = ctorMethod.value as AnyNode;
      const fnScope = new Scope(classScope, true);
      fnScope.define('__new_target__', target);
      if (!superClass) {
        fnScope.define('this', this);
      }

      const params = fnNode.params as AnyNode[];
      for (let i = 0; i < params.length; i++) {
        const param = params[i];
        if (param.type === 'RestElement') {
          self.bindPattern(param.argument as AnyNode, args.slice(i), fnScope, 'declare');
          break;
        }
        self.bindPattern(param, args[i], fnScope, 'declare');
      }

      const stmts = (fnNode.body as AnyNode).body as AnyNode[];
      self.hoistDeclarations(stmts, fnScope);
      for (const stmt of stmts) {
        const res = self.execStatement(stmt, fnScope);
        if (res instanceof ReturnSignal && res.value && typeof res.value === 'object') {
          return res.value;
        }
      }

      return fnScope.exists('this') ? fnScope.get('this') : this;
    } as unknown as new (...args: unknown[]) => unknown;

    if (id && typeof id.name === 'string') {
      classScope.define(id.name, ClassCtor);
    }

    if (superClass) {
      Object.setPrototypeOf(ClassCtor.prototype, superClass.prototype);
      Object.setPrototypeOf(ClassCtor, superClass);
    }

    for (const member of body) {
      if (member.kind === 'constructor') continue;
      const key = member.computed
        ? (this.evalExpr(member.key as AnyNode, classScope) as string | symbol)
        : this.getPropertyKeyName(member.key as AnyNode);
      const methodFn = this.createFunction(member.value as AnyNode, classScope, false);
      const targetObj = member.static ? ClassCtor : ClassCtor.prototype;

      if (member.kind === 'get' || member.kind === 'set') {
        Object.defineProperty(targetObj, key, {
          [member.kind]: methodFn,
          configurable: true,
          enumerable: false,
        });
      } else {
        Object.defineProperty(targetObj, key, {
          value: methodFn,
          writable: true,
          configurable: true,
          enumerable: false,
        });
      }
    }

    return ClassCtor;
  }
}

const sharedInterpreter = new Interpreter();

export function evaluatePlayerScript(source: string, env: Record<string, unknown> = {}): unknown {
  return sharedInterpreter.evaluate(source, env);
}
