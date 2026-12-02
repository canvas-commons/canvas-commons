import {SignalExtensions, capitalize} from '@canvas-commons/core';
import {PropertyMetadata} from '../decorators';
import {getPropertiesOf} from '../decorators/signal';

/**
 * Whether a signal named `name` takes the method `${prefix}${Name}` as its
 * accessor.
 *
 * @remarks
 * The method counts only when the class that defines it also declares the
 * signal. A base class method that merely has a matching name, like
 * `Node.getState` for a signal called `state`, is not an accessor. A compound
 * signal declares the properties in its entries too.
 */
export function hasConventionMethod(
  owner: object,
  prefix: string,
  name: string,
): boolean {
  const methodName = `${prefix}${capitalize(name)}`;
  for (
    let proto: object | null = owner;
    proto;
    proto = Object.getPrototypeOf(proto)
  ) {
    if (Object.prototype.hasOwnProperty.call(proto, methodName)) {
      return declaresProperty(proto, name);
    }
  }
  return false;
}

function declaresProperty(proto: object, name: string): boolean {
  const properties = getPropertiesOf(proto);
  return (
    Object.prototype.hasOwnProperty.call(properties, name) ||
    Object.values(properties).some(meta =>
      meta.compoundEntries.some(([, property]) => property === name),
    )
  );
}

function conventionMethod(owner: any, prefix: string, name: string): any {
  return hasConventionMethod(owner, prefix, name)
    ? owner[`${prefix}${capitalize(name)}`]
    : undefined;
}

export function makeSignalExtensions<TSetterValue, TValue extends TSetterValue>(
  meta: Partial<PropertyMetadata<TValue>> = {},
  owner?: any,
  name?: string,
) {
  const extensions: Partial<SignalExtensions<TSetterValue, TValue>> = {};

  if (name && owner) {
    const setter = meta.setter ?? conventionMethod(owner, 'set', name);
    if (setter) {
      extensions.setter = setter.bind(owner);
    }

    const getter = meta.getter ?? conventionMethod(owner, 'get', name);
    if (getter) {
      extensions.getter = getter.bind(owner);
    }

    const tweener = meta.tweener ?? conventionMethod(owner, 'tween', name);
    if (tweener) {
      extensions.tweener = tweener.bind(owner);
    }
  }

  return extensions;
}
