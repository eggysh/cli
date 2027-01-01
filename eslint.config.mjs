/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { createRequire } from "node:module";
import babelParser from "@babel/eslint-parser";
import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import globals from "globals";

const require = createRequire(import.meta.url);

function extractLeftmostIdentifierName(node) {
  let cur = node;
  while (cur) {
    if (cur.type === "Identifier" || cur.type === "JSXIdentifier") return cur.name;
    if (cur.type === "TSQualifiedName") cur = cur.left;
    else if (cur.type === "MemberExpression" || cur.type === "JSXMemberExpression") cur = cur.object;
    else break;
  }
  return null;
}

const tsAstPlugin = {
  rules: {
    "mark-ts-and-jsx-used": {
      meta: { type: "problem", schema: [] },
      create(context) {
        const mark = (node, name) => {
          if (name) context.sourceCode.markVariableAsUsed(name, node);
        };
        return {
          TSTypeReference(node) {
            mark(node, extractLeftmostIdentifierName(node.typeName));
          },
          TSTypeQuery(node) {
            mark(node, extractLeftmostIdentifierName(node.exprName));
          },
          TSExpressionWithTypeArguments(node) {
            mark(node, extractLeftmostIdentifierName(node.expression));
          },
          TSInterfaceHeritage(node) {
            mark(node, extractLeftmostIdentifierName(node.expression));
          },
          TSClassImplements(node) {
            mark(node, extractLeftmostIdentifierName(node.expression));
          },
          TSParameterProperty(node) {
            const p = node.parameter;
            const id = p?.type === "AssignmentPattern" ? p.left : p;
            if (id?.type === "Identifier") mark(node, id.name);
          },
          JSXOpeningElement(node) {
            const name = extractLeftmostIdentifierName(node.name);
            if (name && (/^[A-Z_$]/.test(name) || node.name?.type === "JSXMemberExpression")) {
              mark(node, name);
            }
          },
          ExportSpecifier(node) {
            mark(node, extractLeftmostIdentifierName(node.local));
          },
        };
      },
    },
    "no-duplicate-enum-values": {
      meta: { type: "problem", schema: [] },
      create(context) {
        return {
          TSEnumDeclaration(node) {
            const seen = new Set();
            const members = node.body?.members || node.members || [];
            for (const member of members) {
              const init = member.initializer;
              if (!init) continue;
              let key;
              if (init.type === "Literal" || init.type === "StringLiteral" || init.type === "NumericLiteral") {
                key = `${typeof init.value}:${String(init.value)}`;
              } else if (
                init.type === "UnaryExpression" &&
                init.operator === "-" &&
                (init.argument?.type === "Literal" || init.argument?.type === "NumericLiteral") &&
                typeof init.argument.value === "number"
              ) {
                key = `number:${String(-init.argument.value)}`;
              } else if (
                init.type === "TemplateLiteral" &&
                init.expressions?.length === 0 &&
                init.quasis?.length === 1
              ) {
                key = `string:${String(init.quasis[0].value?.cooked ?? init.quasis[0].value?.raw ?? "")}`;
              }
              if (key !== undefined) {
                if (seen.has(key)) context.report({ node: member, message: "Duplicate enum member value." });
                else seen.add(key);
              }
            }
          },
        };
      },
    },
    "no-extra-non-null-assertion": {
      meta: { type: "problem", schema: [] },
      create(context) {
        return {
          TSNonNullExpression(node) {
            if (node.expression?.type === "TSNonNullExpression") {
              context.report({ node, message: "Forbidden extra non-null assertion." });
            }
          },
        };
      },
    },
    "no-non-null-asserted-optional-chain": {
      meta: { type: "problem", schema: [] },
      create(context) {
        return {
          TSNonNullExpression(node) {
            const expr = node.expression;
            if (
              expr?.type === "ChainExpression" ||
              expr?.type === "OptionalMemberExpression" ||
              expr?.type === "OptionalCallExpression" ||
              expr?.optional === true
            ) {
              context.report({
                node,
                message: "Optional chain expressions can return undefined by design - non-null assertion is unsafe.",
              });
            }
          },
        };
      },
    },
    "prefer-as-const": {
      meta: { type: "suggestion", schema: [] },
      create(context) {
        return {
          TSAsExpression(node) {
            const expr = node.expression;
            const ann = node.typeAnnotation;
            const lit = ann?.type === "TSLiteralType" ? ann.literal : null;
            if (
              expr &&
              lit &&
              (expr.type === "Literal" || expr.type === "StringLiteral" || expr.type === "NumericLiteral") &&
              (lit.type === "Literal" || lit.type === "StringLiteral" || lit.type === "NumericLiteral") &&
              expr.value === lit.value
            ) {
              context.report({ node: ann, message: "Expected a `const` assertion instead of a literal type annotation." });
            }
          },
        };
      },
    },
  },
};

const sharedTsRules = {
  "@typescript-eslint/mark-ts-and-jsx-used": "error",
  "@typescript-eslint/no-duplicate-enum-values": "error",
  "@typescript-eslint/no-extra-non-null-assertion": "error",
  "@typescript-eslint/no-non-null-asserted-optional-chain": "error",
  "@typescript-eslint/prefer-as-const": "error",
  "no-unused-vars": [
    "error",
    {
      args: "none",
      varsIgnorePattern: "^_",
      caughtErrorsIgnorePattern: "^_",
      destructuredArrayIgnorePattern: "^_",
      ignoreRestSiblings: true,
    },
  ],
  "no-undef": "off",
  "no-redeclare": "off",
  "no-unused-expressions": ["error", { allowShortCircuit: true, allowTernary: true }],
  "no-control-regex": "off",
  "no-useless-escape": "off",
  "no-useless-assignment": "off",
};

export default [
  {
    ignores: ["dist/**", ".test-build/**", "node_modules/**", "coverage/**"],
  },
  js.configs.recommended,
  eslintConfigPrettier,
  {
    files: ["src/**/*.ts", "test/**/*.ts", "templates/backoffice/**/*.ts"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: [require.resolve("@babel/preset-typescript")],
        },
      },
      globals: {
        ...globals.node,
        ...globals.browser,
      },
      ecmaVersion: "latest",
      sourceType: "module",
    },
    plugins: {
      "@typescript-eslint": tsAstPlugin,
    },
    rules: sharedTsRules,
  },
  {
    files: ["templates/backoffice/**/*.tsx"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: [require.resolve("@babel/preset-typescript")],
          parserOpts: {
            plugins: ["jsx"],
          },
        },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      ecmaVersion: "latest",
      sourceType: "module",
    },
    plugins: {
      "@typescript-eslint": tsAstPlugin,
    },
    rules: sharedTsRules,
  },
  {
    files: ["scripts/**/*.mjs", "templates/backoffice/**/*.mjs", "eslint.config.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
      ecmaVersion: "latest",
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-control-regex": "off",
    },
  },
];
