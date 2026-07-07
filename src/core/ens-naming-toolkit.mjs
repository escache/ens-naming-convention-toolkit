/**
 * ENS Naming Convention Toolkit
 *
 * Core library for contract naming conventions, subdomain generation,
 * metadata templates, and registration script generation.
 */

import fs from 'fs';
import path from 'path';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

function findRepoRoot(startDir = process.cwd()) {
  let dir = startDir;
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'docs', 'category-registry.json'))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return startDir;
}

export function loadCategoryRegistry(baseDir) {
  const repoRoot = baseDir ? path.resolve(baseDir, '..', '..') : findRepoRoot();
  const registryPath = path.join(repoRoot, 'docs', 'category-registry.json');
  return JSON.parse(fs.readFileSync(registryPath, 'utf8'));
}

export function loadRootDomains(baseDir) {
  const repoRoot = baseDir ? path.resolve(baseDir, '..', '..') : findRepoRoot();
  const rootPath = path.join(repoRoot, 'docs', 'root-domains.json');
  return JSON.parse(fs.readFileSync(rootPath, 'utf8'));
}

export function normalizeCategory(category) {
  if (!category) return category;
  if (category === 'tokens') return 'token';
  return category;
}

export function formatVersionSegment(version) {
  if (!version) return 'v1';
  const normalized = String(version).trim();
  return normalized.startsWith('v') ? normalized : `v${normalized}`;
}

export function buildCanonicalId({
  org,
  protocol,
  category,
  role,
  variant = null,
  version,
  chainId,
}) {
  const variantPart = variant ? `.${variant}` : '';
  const versionPart = formatVersionSegment(version);
  return `${org}.${protocol}.${normalizeCategory(category)}.${role}${variantPart}.${versionPart}.${chainId}`;
}

export function buildEnsRoot(protocol, category, ensRoot = null) {
  if (ensRoot) return ensRoot;
  return `${protocol}.${normalizeCategory(category)}.cns.eth`;
}

function subdomain(label, ensRoot, description) {
  return {
    label,
    owner: ZERO_ADDRESS,
    description,
    fullDomain: `${label}.${ensRoot}`,
  };
}

const SUBDOMAIN_TEMPLATES = {
  dao: {
    base: (ensRoot) => [
      subdomain('governor', ensRoot, 'Core governance contract'),
      subdomain('token', ensRoot, 'Governance token'),
      subdomain('treasury', ensRoot, 'Treasury management'),
      subdomain('timelock', ensRoot, 'Proposal execution delay'),
    ],
    proxy: (ensRoot) => [
      subdomain('governor', ensRoot, 'Core governance contract'),
      subdomain('governor-impl', ensRoot, 'Governance implementation contract'),
      subdomain('governor-admin', ensRoot, 'Governance proxy admin'),
      subdomain('token', ensRoot, 'Governance token'),
      subdomain('treasury', ensRoot, 'Treasury management'),
      subdomain('timelock', ensRoot, 'Proposal execution delay'),
    ],
  },
  defi: {
    amm: (ensRoot) => [
      subdomain('router', ensRoot, 'Main swap router'),
      subdomain('factory', ensRoot, 'Pool factory'),
      subdomain('quoter', ensRoot, 'Price quoter'),
      subdomain('multicall', ensRoot, 'Batch call contract'),
    ],
    lending: (ensRoot) => [
      subdomain('pool', ensRoot, 'Lending pool'),
      subdomain('oracle', ensRoot, 'Price oracle'),
      subdomain('liquidator', ensRoot, 'Liquidation contract'),
    ],
    default: (ensRoot) => [
      subdomain('core', ensRoot, 'Core protocol contract'),
      subdomain('governance', ensRoot, 'Governance contract'),
    ],
  },
  token: (ensRoot) => [subdomain('token', ensRoot, 'Token contract')],
  l2: (ensRoot) => [
    subdomain('bridge', ensRoot, 'Bridge contract'),
    subdomain('sequencer', ensRoot, 'Sequencer contract'),
  ],
  infra: (ensRoot) => [
    subdomain('oracle', ensRoot, 'Oracle service'),
    subdomain('relayer', ensRoot, 'Relayer service'),
  ],
  default: (ensRoot) => [subdomain('core', ensRoot, 'Core contract')],
};

export class ENSNamingToolkit {
  constructor(options = {}) {
    this.baseDir = options.baseDir || null;
    this.categoryRegistry = options.categoryRegistry || loadCategoryRegistry(this.baseDir);
    this.rootDomains = options.rootDomains || loadRootDomains(this.baseDir);
  }

  get categories() {
    return this.categoryRegistry.roots;
  }

  get subcategories() {
    return this.categoryRegistry.subcategories;
  }

  listCategories({ subcategories = true } = {}) {
    return this.categories.map((category) => ({
      category,
      subcategories: subcategories ? this.subcategories[category] || [] : undefined,
    }));
  }

  shouldIncludeProxySuggestions({ category, subcategory, includeProxy = false }) {
    if (includeProxy) return true;
    if (category !== 'dao') return false;
    return subcategory === 'governor';
  }

  generateSubdomainSuggestions(answers, options = {}) {
    const {
      org,
      protocol,
      category: rawCategory,
      subcategory = null,
      role,
      version,
      chainId,
      variant = null,
      ensRoot: providedEnsRoot = null,
    } = answers;

    const category = normalizeCategory(rawCategory);
    const ensRoot = buildEnsRoot(protocol, category, providedEnsRoot);
    const canonicalId = buildCanonicalId({
      org,
      protocol,
      category,
      role,
      variant,
      version,
      chainId,
    });

    let suggestions = [];

    if (category === 'dao') {
      const template = this.shouldIncludeProxySuggestions({
        category,
        subcategory,
        role,
        ...options,
      })
        ? SUBDOMAIN_TEMPLATES.dao.proxy
        : SUBDOMAIN_TEMPLATES.dao.base;
      suggestions = template(ensRoot);
    } else if (category === 'defi') {
      if (subcategory === 'amm') {
        suggestions = SUBDOMAIN_TEMPLATES.defi.amm(ensRoot);
      } else if (subcategory === 'lending') {
        suggestions = SUBDOMAIN_TEMPLATES.defi.lending(ensRoot);
      } else {
        suggestions = SUBDOMAIN_TEMPLATES.defi.default(ensRoot);
      }
    } else if (category === 'token' || category === 'tokens') {
      suggestions = SUBDOMAIN_TEMPLATES.token(ensRoot);
    } else if (category === 'l2') {
      suggestions = SUBDOMAIN_TEMPLATES.l2(ensRoot);
    } else if (category === 'infra') {
      suggestions = SUBDOMAIN_TEMPLATES.infra(ensRoot);
    } else {
      suggestions = SUBDOMAIN_TEMPLATES.default(ensRoot);
    }

    return { canonicalId, ensRoot, suggestions };
  }

  inferDefaultRole(category, subcategory = null) {
    if (category === 'dao') return 'governor';
    if (category === 'defi' && subcategory === 'amm') return 'router';
    if (category === 'defi' && subcategory === 'lending') return 'pool';
    if (category === 'token' || category === 'tokens') return 'token';
    if (category === 'l2') return 'bridge';
    return 'core';
  }

  suggestSubdomains(protocol, category, options = {}) {
    const normalizedCategory = normalizeCategory(category);
    const subcategory = options.subcategory || null;
    const ensRoot = buildEnsRoot(protocol, normalizedCategory, options.ensRoot);
    const role = options.role || this.inferDefaultRole(normalizedCategory, subcategory);

    return this.generateSubdomainSuggestions(
      {
        org: options.org || protocol,
        protocol,
        category: normalizedCategory,
        subcategory,
        role,
        version: options.version || 'v1-0-0',
        chainId: options.chainId || 1,
        variant: options.variant || null,
        ensRoot,
      },
      options
    );
  }

  generateMetadata(answers, suggestions = null) {
    const result = suggestions || this.generateSubdomainSuggestions(answers);
    const {
      org,
      protocol,
      category: rawCategory,
      subcategory = null,
      role,
      version,
      chainId,
      variant = null,
      ensRoot: providedEnsRoot = null,
    } = answers;

    const category = normalizeCategory(rawCategory);
    const ensRoot = result.ensRoot || buildEnsRoot(protocol, category, providedEnsRoot);

    const metadata = {
      id: result.canonicalId,
      org,
      protocol,
      category,
      role,
      version: formatVersionSegment(version),
      chainId,
      ensRoot,
      addresses: [
        {
          chainId,
          address: ZERO_ADDRESS,
          deployedBlock: 0,
        },
      ],
      subdomains: result.suggestions.map((sub) => ({
        label: sub.label,
        owner: sub.owner,
        description: sub.description,
      })),
    };

    if (subcategory) metadata.subcategory = subcategory;
    if (variant) metadata.variant = variant;

    return metadata;
  }

  generateRegistrationScript(metadata, options = {}) {
    const script = [];
    const ensRoot =
      metadata.ensRoot || buildEnsRoot(metadata.protocol, metadata.category, metadata.ensRoot);

    script.push('#!/bin/bash');
    script.push(`# ENS Registration Script for ${metadata.protocol}`);
    script.push(`# Generated on ${new Date().toISOString()}`);
    script.push('');

    if (metadata.subdomains?.length) {
      metadata.subdomains.forEach((subdomainEntry) => {
        const fullDomain = `${subdomainEntry.label}.${ensRoot}`;
        script.push(`# Register ${subdomainEntry.label} contract`);
        script.push(`ens-contract register ${fullDomain} --owner ${subdomainEntry.owner}`);
        if (subdomainEntry.controller) {
          script.push(`ens-contract set-controller ${fullDomain} ${subdomainEntry.controller}`);
        }
        if (subdomainEntry.resolver) {
          script.push(`ens-contract set-resolver ${fullDomain} ${subdomainEntry.resolver}`);
        }
        script.push('');
      });
    }

    const scriptContent = script.join('\n');
    if (options.dryRun) {
      return { scriptContent, outputPath: null };
    }

    const outputPath =
      options.output || `${metadata.protocol || metadata.org || 'protocol'}-registration.sh`;
    fs.writeFileSync(outputPath, scriptContent);
    return { scriptContent, outputPath };
  }

  formatSuggestionsOutput(protocol, category, result, { verbose = false } = {}) {
    const lines = [];
    lines.push(`\nSubdomain suggestions for ${protocol} (${category}):`);
    lines.push('='.repeat(50));
    lines.push(`ENS root: ${result.ensRoot}`);
    lines.push(`Canonical ID: ${result.canonicalId}`);
    lines.push('');

    result.suggestions.forEach((sub, index) => {
      lines.push(`${index + 1}. ${sub.fullDomain}`);
      if (verbose) {
        lines.push(`   Label: ${sub.label}`);
        lines.push(`   ${sub.description}`);
        lines.push('');
      } else {
        lines.push(`   ${sub.description}`);
      }
    });

    return lines.join('\n');
  }
}

export class ENSNamingWizard extends ENSNamingToolkit {
  constructor(options = {}) {
    super(options);
    this.namingValidator = options.namingValidator || null;
    this.schemaValidator = options.schemaValidator || null;
    this.crossRefValidator = options.crossRefValidator || null;
  }

  async runWizard(options = {}) {
    console.log('\nENS Contract Naming Wizard');
    console.log('='.repeat(40));
    console.log('This wizard will guide you through creating compliant contract metadata.');
    console.log('');

    const answers = options.dryRun ? this.getDefaultAnswers(options) : await this.collectAnswers();

    const suggestions = this.generateSubdomainSuggestions(answers, options);
    const metadata = this.generateMetadata(answers, suggestions);

    if (!options.dryRun) {
      this.displayResults(answers, suggestions, metadata);
    }

    return { answers, suggestions, metadata };
  }

  getDefaultAnswers(options = {}) {
    return {
      org: options.org || 'example-org',
      protocol: options.protocol || 'example-protocol',
      category: options.category || 'defi',
      subcategory: options.subcategory || 'amm',
      role: options.role || 'router',
      version: options.version || 'v1-0-0',
      chainId: options.chainId || 1,
      variant: options.variant || null,
      ensRoot: options.ensRoot || null,
    };
  }

  async collectAnswers() {
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const question = (prompt) =>
      new Promise((resolve) => {
        rl.question(prompt, resolve);
      });

    const answers = {};

    try {
      while (!answers.org) {
        answers.org = await question('Organization name (lowercase, hyphen-separated): ');
        if (!answers.org) {
          console.log('Organization name is required');
          continue;
        }
        if (!/^[a-z0-9-]+$/.test(answers.org)) {
          console.log(
            'Organization name must contain only lowercase letters, numbers, and hyphens'
          );
          answers.org = '';
        }
      }

      while (!answers.protocol) {
        answers.protocol = await question('Protocol name (lowercase, hyphen-separated): ');
        if (!answers.protocol) {
          console.log('Protocol name is required');
          continue;
        }
        if (!/^[a-z0-9.-]+$/.test(answers.protocol)) {
          console.log(
            'Protocol name must contain only lowercase letters, numbers, dots, and hyphens'
          );
          answers.protocol = '';
        }
      }

      console.log('\nAvailable categories:');
      this.categories.forEach((cat, i) => {
        console.log(`  ${i + 1}. ${cat}`);
      });

      const categoryIndex = await question('\nSelect category (number): ');
      const categoryNum = parseInt(categoryIndex, 10) - 1;
      if (categoryNum < 0 || categoryNum >= this.categories.length) {
        throw new Error('Invalid category selection');
      }
      answers.category = this.categories[categoryNum];

      const subcategories = this.subcategories[answers.category] || [];
      if (subcategories.length > 0) {
        console.log(`\nAvailable subcategories for ${answers.category}:`);
        subcategories.forEach((sub, i) => {
          console.log(`  ${i + 1}. ${sub}`);
        });

        const subcategoryIndex = await question(
          '\nSelect subcategory (number, or press Enter to skip): '
        );
        if (subcategoryIndex.trim()) {
          const subcategoryNum = parseInt(subcategoryIndex, 10) - 1;
          if (subcategoryNum >= 0 && subcategoryNum < subcategories.length) {
            answers.subcategory = subcategories[subcategoryNum];
          }
        }
      }

      answers.role = await question('Contract role/function (e.g., router, factory, governor): ');
      if (!answers.role) {
        throw new Error('Contract role is required');
      }

      while (!answers.version) {
        answers.version = await question('Version (e.g., v1, v1-0, v1-0-0): ');
        if (!answers.version) {
          answers.version = 'v1';
          break;
        }
        const versionPattern = /^v[0-9]+(-[0-9]+)?(-[0-9]+)?$/;
        if (!versionPattern.test(answers.version)) {
          console.log(
            'Version must follow format: v{num}, v{num}-{num}, or v{num}-{num}-{num} (e.g., v1, v1-0, v1-0-0)'
          );
          answers.version = '';
        }
      }

      while (!answers.chainId) {
        const chainIdInput = await question('Chain ID (e.g., 1 for mainnet): ');
        const chainIdNum = parseInt(chainIdInput, 10);
        if (Number.isNaN(chainIdNum) || chainIdNum < 1) {
          console.log('Chain ID must be a positive integer');
          continue;
        }
        answers.chainId = chainIdNum;
      }

      answers.variant = await question('Variant (optional, press Enter to skip): ');
      if (!answers.variant?.trim()) {
        answers.variant = null;
      }

      const defaultEnsRoot = buildEnsRoot(answers.protocol, answers.category);
      answers.ensRoot = await question(`ENS root domain (e.g., ${defaultEnsRoot}): `);
      if (!answers.ensRoot) {
        answers.ensRoot = defaultEnsRoot;
      }
    } finally {
      rl.close();
    }

    return answers;
  }

  displayResults(answers, suggestions, metadata) {
    console.log(`\n${'='.repeat(50)}`);
    console.log('WIZARD RESULTS');
    console.log('='.repeat(50));

    console.log('\nCanonical ID:');
    console.log(`  ${suggestions.canonicalId}`);

    console.log('\nSuggested Subdomains:');
    suggestions.suggestions.forEach((sub, i) => {
      console.log(`  ${i + 1}. ${sub.fullDomain}`);
      console.log(`     ${sub.description}`);
    });

    console.log('\nGenerated Metadata:');
    console.log(JSON.stringify(metadata, null, 2));

    console.log('\nNext Steps:');
    console.log('1. Review and customize the metadata');
    console.log('2. Fill in actual contract addresses');
    console.log('3. Run validation: ens-naming validate-name <domain>');
    console.log('4. Generate registration script: ens-naming register <metadata-file>');
  }
}

export default ENSNamingToolkit;
